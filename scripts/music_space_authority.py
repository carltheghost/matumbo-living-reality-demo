"""Local Music compartment authority. No provider execution or financial authority.

Private data and grants are encrypted outside the document root. Session authority
comes from an OS-local, one-use owner ticket or an explicit playlist invitation.
ML-DSA receipts attest this local service's exact snapshot, not global ownership.
"""
from contextlib import contextmanager
from pathlib import Path
from threading import RLock
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
from urllib.parse import urlsplit, parse_qs

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import serialization, hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.asymmetric.mldsa import MLDSA65PrivateKey

OBJECT_ID = re.compile(r"^obj_[0-9a-f]{32}$")
LINEAGE_ID = re.compile(r"^lin_[0-9a-f]{32}$")
COMMAND_ID = re.compile(r"^[a-zA-Z0-9_-]{16,100}$")
CONTEXT = b"matumbo.music-space-relic.v1"
MAX_OBJECTS, MAX_GRANTS, MAX_COMMANDS = 100, 100, 5000
MAX_PLAINTEXT_BYTES = 2_000_000


class SpaceError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code = status, code


def reject(status, code, message):
    raise SpaceError(status, code, message)


def encoded(value):
    # This is a named local JSON codec, not a claim of RFC 8785 equivalence.
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def b64(value):
    return base64.b64encode(value).decode("ascii")


def unb64(value):
    if not isinstance(value, str) or len(value) > 3_000_000:
        raise ValueError("Invalid binary field")
    return base64.b64decode(value, validate=True)


def digest(value):
    return hashlib.sha256(value).hexdigest()


def text(value, limit, *, empty=True):
    if not isinstance(value, str) or len(value) > limit or (not empty and not value.strip()):
        reject(400, "invalid_text", "Use bounded text for this field.")
    return value


def exact(value, allowed, required=()):
    if not isinstance(value, dict) or set(value) - set(allowed) or set(required) - set(value):
        reject(400, "invalid_fields", "Unsupported or missing request fields.")


def safe_playlist(value):
    exact(value, {"id", "name", "entries"}, {"id", "name", "entries"})
    if not re.fullmatch(r"playlist_[0-9a-f]{32}", value["id"] if isinstance(value["id"], str) else ""):
        reject(400, "invalid_playlist", "Choose a saved playlist.")
    name = text(value["name"], 80, empty=False)
    if not isinstance(value["entries"], list) or len(value["entries"]) > 100:
        reject(400, "playlist_limit", "Share at most 100 references in this local playlist.")
    entries = []
    for entry in value["entries"]:
        exact(entry, {"id", "title", "provider", "url"}, {"id", "title", "provider"})
        track_id = text(entry["id"], 80, empty=False)
        provider = entry["provider"]
        if not isinstance(provider, str) or provider not in {"youtube", "spotify", "apple", "audio"}:
            reject(400, "invalid_provider", "Unsupported provider reference.")
        item = {"id": track_id, "title": text(entry["title"], 240), "provider": provider}
        url = entry.get("url")
        if url is not None:
            text(url, 1000, empty=False)
            try:
                parts = urlsplit(url)
                port = parts.port
            except ValueError:
                reject(400, "unsafe_reference", "Use a valid official provider link.")
            allowed = {"youtube": {"www.youtube.com", "youtube.com", "youtu.be"},
                       "spotify": {"open.spotify.com"}, "apple": {"music.apple.com"}, "audio": set()}
            if (parts.scheme != "https" or parts.hostname not in allowed[provider]
                    or parts.username or parts.password or port not in {None, 443}
                    or parts.fragment or set(parse_qs(parts.query)) - {"v", "list", "i"}):
                reject(400, "unsafe_reference", "Share an ordinary official provider link; private audio URLs stay local.")
            item["url"] = url
        entries.append(item)
    return {"id": value["id"], "name": name, "entries": entries, "referencesOnly": True}


class MusicSpaceAuthority:
    """One local authority for the Music object's protected interior facet.

    The existing browser store remains owner of its local queue/placement. This
    service is the sole owner of new private Studio contents and sharing grants.
    Browser backups never import or overwrite this protected facet.
    """
    def __init__(self, directory, *, clock=time.time):
        self.directory = Path(directory).resolve()
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.clock, self.lock = clock, RLock()
        self.sessions, self.owner_tickets = {}, {}
        self.db_path = self.directory / "music-spaces.sqlite3"
        key_path, sign_path = self.directory / "storage.key", self.directory / "relic-signing.pem"
        marker_path = self.directory / "authority.json"
        existing = [p.exists() for p in [key_path, sign_path, marker_path, self.db_path]]
        if any(existing) and not all(existing):
            raise RuntimeError("Music authority files are incomplete. Restore the matching backup; no replacement keys were generated.")
        if not any(existing):
            key = AESGCM.generate_key(bit_length=256)
            signer = MLDSA65PrivateKey.generate()
            self._create_private(key_path, key)
            self._create_private(sign_path, signer.private_bytes(serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
            public = signer.public_key().public_bytes(serialization.Encoding.DER,
                serialization.PublicFormat.SubjectPublicKeyInfo)
            self._create_private(marker_path, encoded({"schema": "matumbo.music-authority/1",
                                                       "keyId": "sha256:" + digest(public)}))
            self._create_private(self.db_path, b"")
        try:
            self.master = key_path.read_bytes()
            if len(self.master) != 32:
                raise ValueError("Bad storage key")
            self.signer = serialization.load_pem_private_key(sign_path.read_bytes(), password=None)
            if not isinstance(self.signer, MLDSA65PrivateKey):
                raise ValueError("Wrong signing algorithm")
            self.public_bytes = self.signer.public_key().public_bytes(serialization.Encoding.DER,
                serialization.PublicFormat.SubjectPublicKeyInfo)
            self.key_id = "sha256:" + digest(self.public_bytes)
            marker = json.loads(marker_path.read_text())
            if marker != {"schema": "matumbo.music-authority/1", "keyId": self.key_id}:
                raise ValueError("Authority key mismatch")
        except (ValueError, TypeError, OSError) as error:
            raise RuntimeError("Music authority keys are invalid. Existing data was not reset.") from error
        self.command_key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None,
            info=b"matumbo.music-space.command-fingerprint.v1").derive(self.master)
        self.db = sqlite3.connect(self.db_path, check_same_thread=False, isolation_level=None)
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS objects(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, envelope BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS invitations(token_hash TEXT PRIMARY KEY, object_id TEXT NOT NULL, grant_id TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS commands(object_id TEXT NOT NULL, command_id TEXT NOT NULL,
                body_hash TEXT NOT NULL, envelope BLOB NOT NULL, PRIMARY KEY(object_id, command_id));
        """)
        # Startup authenticates every persisted object instead of replacing damaged data.
        for object_id, revision, envelope in self.db.execute("SELECT id,revision,envelope FROM objects"):
            self._decode(object_id, revision, envelope)

    @staticmethod
    def _create_private(path, data):
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())

    @contextmanager
    def transaction(self):
        with self.lock:
            self.db.execute("BEGIN IMMEDIATE")
            try:
                yield
                self.db.execute("COMMIT")
            except BaseException:
                self.db.execute("ROLLBACK")
                raise

    def _encrypt(self, value, context):
        # A fresh per-record data key is wrapped by the PC-local storage key.
        plaintext = encoded(value)
        if len(plaintext) > MAX_PLAINTEXT_BYTES:
            reject(413, "state_limit", "This protected snapshot exceeds the local storage limit. No changes were saved.")
        key, nonce, wrap_nonce = AESGCM.generate_key(bit_length=256), secrets.token_bytes(12), secrets.token_bytes(12)
        return encoded({"profile": "matumbo.local-aesgcm/1", "nonce": b64(nonce),
                        "wrappedKeyNonce": b64(wrap_nonce),
                        "wrappedKey": b64(AESGCM(self.master).encrypt(wrap_nonce, key, context + b"|key")),
                        "ciphertext": b64(AESGCM(key).encrypt(nonce, plaintext, context))})

    def _decrypt(self, value, context):
        try:
            blob = json.loads(value)
            if blob["profile"] != "matumbo.local-aesgcm/1":
                raise ValueError("Unknown encryption profile")
            key = AESGCM(self.master).decrypt(unb64(blob["wrappedKeyNonce"]), unb64(blob["wrappedKey"]), context + b"|key")
            plain = AESGCM(key).decrypt(unb64(blob["nonce"]), unb64(blob["ciphertext"]), context)
            return json.loads(plain)
        except (InvalidTag, ValueError, KeyError, TypeError, UnicodeError):
            reject(503, "storage_integrity", "Protected Music data could not be authenticated. It was not reset.")

    def _decode(self, object_id, revision, envelope):
        state = self._decrypt(envelope, encoded(["music-space", object_id, revision]))
        if state["objectId"] != object_id or state["revision"] != revision:
            reject(503, "storage_identity", "Protected object identity does not match storage.")
        return state

    def _load(self, object_id):
        if not isinstance(object_id, str) or not OBJECT_ID.fullmatch(object_id):
            reject(400, "invalid_object", "Use the canonical Music object identity.")
        row = self.db.execute("SELECT revision,envelope FROM objects WHERE id=?", (object_id,)).fetchone()
        if not row:
            reject(404, "object_missing", "This Music interior has not been registered on this PC.")
        return self._decode(object_id, *row)

    def _save(self, state):
        context = encoded(["music-space", state["objectId"], state["revision"]])
        self.db.execute("INSERT OR REPLACE INTO objects VALUES(?,?,?)",
                        (state["objectId"], state["revision"], self._encrypt(state, context)))

    def mint_owner_ticket(self):
        """OS-local launcher API only. There is intentionally no HTTP mint route."""
        with self.lock:
            self.owner_tickets = {key: expiry for key, expiry in self.owner_tickets.items() if expiry > self.clock()}
            if len(self.owner_tickets) >= 16:
                reject(429, "ticket_limit", "Wait for earlier owner tickets to expire.")
            token = secrets.token_urlsafe(32)
            self.owner_tickets[digest(token.encode())] = self.clock() + 120
            return token

    def claim(self, token):
        text(token, 200, empty=False)
        hashed = digest(token.encode())
        with self.lock:
            self.sessions = {key: value for key, value in self.sessions.items() if value["expiresAt"] > self.clock()}
            if len(self.sessions) >= 128:
                reject(429, "session_limit", "The local session limit has been reached. Restart the service to end old sessions.")
            expiry = self.owner_tickets.pop(hashed, 0)
            if expiry > self.clock():
                principal = {"role": "owner"}
            else:
                row = self.db.execute("SELECT object_id,grant_id FROM invitations WHERE token_hash=?", (hashed,)).fetchone()
                if not row:
                    reject(401, "invalid_invitation", "This local invitation is invalid or expired.")
                state = self._load(row[0])
                grant = self._grant(state, row[1])
                if not hmac.compare_digest(grant["tokenHash"], hashed):
                    reject(401, "invalid_invitation", "This local invitation is invalid.")
                principal = {"role": "listener", "objectId": row[0], "grantId": row[1]}
            session = secrets.token_urlsafe(32)
            self.sessions[digest(session.encode())] = {**principal, "expiresAt": self.clock() + 12 * 3600}
            return session, self._session_view(principal)

    def _grant(self, state, grant_id):
        grant = next((g for g in state["grants"] if g["id"] == grant_id), None)
        if (not grant or not grant["active"] or grant["expiresAt"] <= self.clock()
                or not state["sharedPlaylist"] or grant["playlistId"] != state["sharedPlaylist"]["id"]):
            reject(403, "grant_revoked", "This playlist invitation has expired, changed, or been revoked.")
        return grant

    def principal(self, session, object_id=None, *, owner=False):
        if not isinstance(session, str) or len(session) > 200:
            reject(401, "sign_in_required", "Open Music using this PC's local launcher or a playlist invitation.")
        principal = self.sessions.get(digest(session.encode()))
        if not principal or principal["expiresAt"] <= self.clock():
            reject(401, "sign_in_required", "The local Music session has expired. Reopen from the local launcher.")
        if principal["role"] != "owner":
            if owner or (object_id is not None and principal["objectId"] != object_id):
                reject(403, "permission_denied", "This session can only read its invited playlist.")
            self._grant(self._load(principal["objectId"]), principal["grantId"])
        return principal

    @staticmethod
    def _session_view(principal):
        return {"role": principal["role"], "objectId": principal.get("objectId"),
                "permissions": ["read", "edit", "share", "seal"] if principal["role"] == "owner" else ["read-shared-playlist"]}

    def status(self, session=None):
        with self.lock:
            try:
                user = self._session_view(self.principal(session))
            except SpaceError:
                user = None
            return {"schema": "matumbo.music-space-status/1", "session": user,
                    "cryptography": {"atRest": "AES-256-GCM", "relicSignatures": "ML-DSA-65",
                        "hybridKeyExchange": False, "endToEndEncryption": False, "productionPqcVerified": False,
                        "authorityKeyId": self.key_id}, "scope": "this PC's loopback service"}

    def register(self, session, identity):
        exact(identity, {"objectId", "lineageId"}, {"objectId", "lineageId"})
        if not OBJECT_ID.fullmatch(str(identity["objectId"])) or not LINEAGE_ID.fullmatch(str(identity["lineageId"])):
            reject(400, "invalid_identity", "Use the existing canonical object and lineage IDs.")
        with self.transaction():
            self.principal(session, owner=True)
            try:
                state = self._load(identity["objectId"])
                if state["lineageId"] != identity["lineageId"]:
                    reject(409, "lineage_conflict", "The registered lineage cannot be replaced.")
            except SpaceError as error:
                if error.status != 404:
                    raise
                if self.db.execute("SELECT count(*) FROM objects").fetchone()[0] >= MAX_OBJECTS:
                    reject(409, "object_limit", "The local Music object limit has been reached.")
                state = {"schema": "matumbo.music-space/1", **identity, "revision": 0, "policyEpoch": 0,
                         "studio": {"text": ""}, "sharedPlaylist": None, "grants": [], "relic": None}
                self._save(state)
            return self._owner_view(state)

    def _owner_view(self, state):
        return {**{k: v for k, v in state.items() if k != "grants"}, "role": "owner",
                "grants": [{k: v for k, v in grant.items() if k != "tokenHash"} for grant in state["grants"]]}

    def read(self, session, object_id):
        with self.lock:
            actor = self.principal(session, object_id)
            state = self._load(object_id)
            if actor["role"] == "owner":
                return self._owner_view(state)
            # Build a positive whitelist. Never return private state then redact it.
            return {"schema": state["schema"], "objectId": state["objectId"],
                    "lineageId": state["lineageId"], "revision": state["revision"],
                    "policyEpoch": state["policyEpoch"], "role": "listener",
                    "sharedPlaylist": state["sharedPlaylist"], "permissions": ["read-shared-playlist"]}

    def command(self, session, object_id, command):
        exact(command, {"commandId", "expectedRevision", "operation", "payload"},
              {"commandId", "expectedRevision", "operation", "payload"})
        if not COMMAND_ID.fullmatch(str(command["commandId"])) or type(command["expectedRevision"]) is not int:
            reject(400, "invalid_command", "Use a command ID and exact expected revision.")
        # The database must not reveal a plain hash that permits guessing a
        # short private note. This fingerprint has a separate derived key.
        body_hash = hmac.new(self.command_key, encoded(command), hashlib.sha256).hexdigest()
        command_context = encoded(["music-command", object_id, command["commandId"], body_hash])
        with self.transaction():
            self.principal(session, object_id, owner=True)
            previous = self.db.execute("SELECT body_hash,envelope FROM commands WHERE object_id=? AND command_id=?",
                                       (object_id, command["commandId"])).fetchone()
            if previous:
                if previous[0] != body_hash:
                    reject(409, "command_conflict", "This command ID was used for a different operation.")
                return self._decrypt(previous[1], command_context)
            if self.db.execute("SELECT count(*) FROM commands WHERE object_id=?", (object_id,)).fetchone()[0] >= MAX_COMMANDS:
                reject(409, "history_limit", "The local accepted-command history limit has been reached.")
            state = self._load(object_id)
            if state["revision"] != command["expectedRevision"]:
                reject(409, "stale_revision", "Music changed. Refresh the interior before applying this edit.")
            payload, operation, result = command["payload"], command["operation"], {}
            if operation == "studio.write":
                exact(payload, {"text"}, {"text"})
                state["studio"] = {"text": text(payload["text"], 8000)}
            elif operation == "playlist.share":
                shared = safe_playlist(payload)
                if state["sharedPlaylist"] and shared["id"] != state["sharedPlaylist"]["id"]:
                    for grant in state["grants"]:
                        grant["active"] = False
                state["sharedPlaylist"] = shared
                state["policyEpoch"] += 1
            elif operation == "grant.create":
                exact(payload, {"label", "expiresInSeconds"}, {"label", "expiresInSeconds"})
                seconds = payload["expiresInSeconds"]
                if type(seconds) is not int or not 60 <= seconds <= 7 * 86400 or not state["sharedPlaylist"]:
                    reject(400, "invalid_grant", "Share a playlist first; invitations may last one minute to seven days.")
                if len(state["grants"]) >= MAX_GRANTS:
                    reject(409, "grant_limit", "The local invitation limit has been reached.")
                token, grant_id = secrets.token_urlsafe(32), "grant_" + secrets.token_hex(16)
                grant = {"id": grant_id, "label": text(payload["label"], 80, empty=False),
                         "playlistId": state["sharedPlaylist"]["id"], "active": True,
                         "expiresAt": int(self.clock()) + seconds, "tokenHash": digest(token.encode())}
                state["grants"].append(grant)
                self.db.execute("INSERT INTO invitations VALUES(?,?,?)", (grant["tokenHash"], object_id, grant_id))
                state["policyEpoch"] += 1
                result = {"invitation": token, "grantId": grant_id}
            elif operation == "grant.revoke":
                exact(payload, {"grantId"}, {"grantId"})
                grant = next((g for g in state["grants"] if g["id"] == payload["grantId"]), None)
                if not grant:
                    reject(404, "grant_missing", "Invitation no longer exists.")
                grant["active"] = False
                state["policyEpoch"] += 1
            elif operation == "relic.seal":
                exact(payload, {"name", "browserRelicDigest"}, {"name"})
                if state["relic"]:
                    reject(409, "already_sealed", "This interior already has an immutable signed relic.")
                browser_digest = payload.get("browserRelicDigest")
                if browser_digest is not None and not re.fullmatch(r"sha256:[0-9a-f]{64}", str(browser_digest)):
                    reject(400, "invalid_digest", "Invalid local relic reference.")
                core = {"schema": "matumbo.music-space-relic/1", "objectId": object_id,
                        "lineageId": state["lineageId"], "sourceRevision": state["revision"],
                        "policyEpoch": state["policyEpoch"], "name": text(payload["name"], 80, empty=False),
                        "sealedAt": int(self.clock()), "timestampAuthority": "local-service-clock",
                        "studio": state["studio"], "sharedPlaylist": state["sharedPlaylist"],
                        "browserRelicDigest": browser_digest, "algorithm": "ML-DSA-65", "keyId": self.key_id}
                signed_bytes = encoded(core)
                state["relic"] = {"profile": "matumbo.music-space-signature/1", "payload": b64(signed_bytes),
                                  "signature": b64(self.signer.sign(signed_bytes, context=CONTEXT)),
                                  "keyId": self.key_id, "algorithm": "ML-DSA-65"}
                result = {"relic": state["relic"]}
            else:
                reject(400, "unsupported_operation", "This interior does not support that action.")
            state["revision"] += 1
            self._save(state)
            receipt = {"status": "accepted", "scope": "local-service", "objectId": object_id,
                       "commandId": command["commandId"], "revision": state["revision"],
                       "policyEpoch": state["policyEpoch"], "result": result}
            self.db.execute("INSERT INTO commands VALUES(?,?,?,?)", (object_id, command["commandId"],
                body_hash, self._encrypt(receipt, command_context)))
            return receipt

    def verify(self, session, object_id, relic):
        with self.lock:
            self.principal(session, object_id, owner=True)
            exact(relic, {"profile", "payload", "signature", "keyId", "algorithm"},
                  {"profile", "payload", "signature", "keyId", "algorithm"})
            try:
                if (relic["profile"] != "matumbo.music-space-signature/1" or relic["keyId"] != self.key_id
                        or relic["algorithm"] != "ML-DSA-65"):
                    raise ValueError("Untrusted signature profile")
                payload = unb64(relic["payload"])
                self.signer.public_key().verify(unb64(relic["signature"]), payload, context=CONTEXT)
                core = json.loads(payload)
                if (core["objectId"] != object_id or core["keyId"] != self.key_id
                        or core["algorithm"] != "ML-DSA-65" or core["schema"] != "matumbo.music-space-relic/1"):
                    raise ValueError("Wrong signed context")
                return {"valid": True, "algorithm": "ML-DSA-65", "keyId": self.key_id,
                        "sourceRevision": core["sourceRevision"], "scope": "local-service-snapshot"}
            except (InvalidSignature, ValueError, KeyError, TypeError, UnicodeError):
                reject(422, "invalid_signature", "The relic signature, identity, or trusted authority did not verify.")

    def close(self):
        with self.lock:
            self.sessions.clear()
            self.owner_tickets.clear()
            self.db.close()
