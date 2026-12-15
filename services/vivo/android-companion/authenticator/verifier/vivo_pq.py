"""Local, operator-enrolled ML-DSA-65 relying party. Uses Python 3 and OpenSSL 3.5+."""

import argparse
import base64
from contextlib import closing
import hashlib
from pathlib import Path
import re
import secrets
import sqlite3
import subprocess
import sys
import tempfile
import time

# RFC 9881 ML-DSA-65 SubjectPublicKeyInfo header, followed by the 1952-byte public key.
SPKI_HEADER = bytes.fromhex("308207b2300b0609608648016503040312038207a100")
PUBLIC_BYTES = 1952
SIGNATURE_BYTES = 3309
LIFETIME = 120


def now():
    return int(time.time())


def encode(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def decode(field, size):
    if len(field) != (size * 8 + 5) // 6 or not re.fullmatch(r"[A-Za-z0-9_-]+", field):
        raise ValueError("Invalid encoded field.")
    raw = base64.urlsafe_b64decode(field + "=" * (-len(field) % 4))
    if len(raw) != size or encode(raw) != field:
        raise ValueError("Noncanonical encoded field.")
    return raw


def validate_binding(origin, account):
    match = re.fullmatch(r"https://([a-z0-9.-]{1,253})(?::([1-9][0-9]{0,4}))?", origin)
    if not match:
        raise ValueError("Expected a canonical lowercase HTTPS origin.")
    host, port = match.groups()
    labels = host.split(".")
    if not all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels):
        raise ValueError("Invalid DNS hostname.")
    if not re.match(r"[a-z]", labels[-1]) or port and (int(port) > 65535 or port == "443"):
        raise ValueError("Invalid hostname or noncanonical port.")
    if not re.fullmatch(r"[A-Za-z0-9@._+-]{1,128}", account):
        raise ValueError("Invalid account name.")


def remove_line_ending(line):
    if line.endswith("\r\n"):
        return line[:-2]
    return line[:-1] if line.endswith("\n") else line


def parse_line(line, tag, count):
    if len(line) > 6144:
        raise ValueError("Input is too long.")
    fields = remove_line_ending(line).split("|", count)
    if len(fields) != count or fields[0] != tag:
        raise ValueError("Unexpected input format.")
    return fields


def open_store(path):
    db = sqlite3.connect(path)
    db.execute("PRAGMA foreign_keys=ON")
    db.executescript("""
        CREATE TABLE IF NOT EXISTS credentials (
            id TEXT PRIMARY KEY, origin TEXT NOT NULL, account TEXT NOT NULL,
            public_key BLOB NOT NULL, UNIQUE(origin, account)
        );
        CREATE TABLE IF NOT EXISTS challenges (
            nonce TEXT PRIMARY KEY, credential TEXT NOT NULL REFERENCES credentials(id),
            issued INTEGER NOT NULL, expires INTEGER NOT NULL
        );
    """)
    return db


def enroll(db, origin, account, line):
    validate_binding(origin, account)
    _, enrolled_origin, enrolled_account, kid, key = parse_line(line, "VIVO-PQ1.ENROLL", 5)
    if (enrolled_origin, enrolled_account) != (origin, account):
        raise ValueError("Enrollment does not match the expected origin and account.")
    public = decode(key, PUBLIC_BYTES)
    if encode(hashlib.sha256(public).digest()) != kid:
        raise ValueError("Incorrect public-key fingerprint.")
    with db:
        db.execute("INSERT OR IGNORE INTO credentials VALUES (?,?,?,?)", (kid, origin, account, public))
        saved = db.execute(
            "SELECT public_key FROM credentials WHERE id=? AND origin=? AND account=?", (kid, origin, account)
        ).fetchone()
        if saved != (public,):
            raise ValueError("An existing registration conflicts with this enrollment.")
    return f"Enrolled {account} at {origin}\nSHA-256 public key fingerprint\n{kid}"


def revoke(db, origin, account, fingerprint):
    validate_binding(origin, account)
    decode(fingerprint, 32)
    with db:
        db.execute("BEGIN IMMEDIATE")
        binding = (origin, account, fingerprint)
        row = db.execute("SELECT 1 FROM credentials WHERE origin=? AND account=? AND id=?", binding).fetchone()
        if row is None:
            raise ValueError("No current registration matches this origin, account and fingerprint.")
        db.execute("DELETE FROM challenges WHERE credential=?", (fingerprint,))
        db.execute("DELETE FROM credentials WHERE origin=? AND account=? AND id=?", binding)
    return f"Revoked {fingerprint} for {account} at {origin}"


def challenge_line(origin, account, kid, nonce, issued, expires):
    return "|".join(("VIVO-PQ1.LOGIN", origin, account, kid, nonce, str(issued), str(expires)))


def matching_number(message):
    """Display the same short comparison number as the phone for this exact challenge."""
    digest = hashlib.sha256(message.encode("ascii")).digest()
    return f"{int.from_bytes(digest[:4], 'big') % 1_000_000:06d}"


def challenge(db, origin, account):
    validate_binding(origin, account)
    with db:
        issued = now()
        expires = issued + LIFETIME
        db.execute("DELETE FROM challenges WHERE expires <= ?", (issued,))
        row = db.execute("SELECT id FROM credentials WHERE origin=? AND account=?", (origin, account)).fetchone()
        if row is None:
            raise ValueError("Unknown registration.")
        nonce = encode(secrets.token_bytes(32))
        db.execute("INSERT INTO challenges VALUES (?,?,?,?)", (nonce, row[0], issued, expires))
    return challenge_line(origin, account, row[0], nonce, issued, expires)


def verify_signature(public, message, signature):
    with tempfile.TemporaryDirectory() as temp:
        directory = Path(temp)
        (directory / "public.der").write_bytes(SPKI_HEADER + public)
        (directory / "signature.bin").write_bytes(signature)
        (directory / "message.txt").write_bytes(message.encode("ascii"))
        result = subprocess.run(
            ["openssl", "pkeyutl", "-verify", "-rawin", "-pubin", "-keyform", "DER",
             "-inkey", "public.der", "-sigfile", "signature.bin", "-in", "message.txt"],
            cwd=directory, capture_output=True, timeout=10
        )
        if result.returncode:
            raise ValueError("ML-DSA-65 verification failed. A valid signature and OpenSSL 3.5+ are required.")


def verify(db, origin, account, expected_challenge, line):
    validate_binding(origin, account)
    _, nonce, encoded_signature = parse_line(line, "VIVO-PQ1.PROOF", 3)
    decode(nonce, 32)
    signature = decode(encoded_signature, SIGNATURE_BYTES)
    with db:
        # Serialize claim and consume, including across separate verifier processes.
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("""
            SELECT c.id, c.public_key, q.issued, q.expires FROM challenges q
            JOIN credentials c ON c.id=q.credential WHERE q.nonce=? AND c.origin=? AND c.account=?
        """, (nonce, origin, account)).fetchone()
        if row is None:
            raise ValueError("Unknown, consumed, or mismatched challenge.")
        kid, public, issued, expires = row
        if not issued <= now() < expires:
            raise ValueError("Challenge is outside its validity period.")
        message = challenge_line(origin, account, kid, nonce, issued, expires)
        if remove_line_ending(expected_challenge) != message:
            raise ValueError("Response belongs to a different login attempt.")
        verify_signature(public, message, signature)
        if not issued <= now() < expires:
            raise ValueError("Challenge is outside its validity period.")
        db.execute("DELETE FROM challenges WHERE nonce=?", (nonce,))
    return "Verified one login for " + account + " at " + origin


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, required=True, help="local SQLite registration and challenge state")
    parser.add_argument("command", choices=("enroll", "challenge", "verify", "revoke"))
    parser.add_argument("origin", help="expected canonical HTTPS relying-party origin")
    parser.add_argument("account", help="expected case-sensitive account")
    parser.add_argument("--challenge-file", type=Path, help="the challenge saved for this login attempt (verify only)")
    parser.add_argument("--fingerprint", help="expected enrolled key fingerprint (revoke only)")
    args = parser.parse_args()
    if (args.command == "revoke") != (args.fingerprint is not None):
        parser.error("--fingerprint is required for revoke and applies only to revoke.")
    if (args.command == "verify") != (args.challenge_file is not None):
        parser.error("--challenge-file is required for verify and applies only to verify.")
    try:
        with closing(open_store(args.db)) as db:
            if args.command == "revoke":
                result = revoke(db, args.origin, args.account, args.fingerprint)
            elif args.command == "challenge":
                result = challenge(db, args.origin, args.account)
                # Keep stdout machine-readable when the caller saves it as the expected challenge.
                print(f"Match on your phone  {matching_number(result)}", file=sys.stderr)
            else:
                line = sys.stdin.buffer.read(6145).decode("ascii")
                if args.command == "enroll":
                    result = enroll(db, args.origin, args.account, line)
                else:
                    with args.challenge_file.open("rb") as expected:
                        login = expected.read(1025).decode("ascii")
                    result = verify(db, args.origin, args.account, login, line)
        print(result)
    except (ValueError, sqlite3.Error, OSError, subprocess.SubprocessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
