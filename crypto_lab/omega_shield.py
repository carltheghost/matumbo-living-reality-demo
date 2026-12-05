"""Omega-Shield research composition. AES-GCM supplies confidentiality/integrity.

The experimental graph is a reversible encoding INSIDE the authenticated
boundary. No security credit is assigned to it. The 2-of-3 recovery uses
standard degree-one Shamir sharing over GF(256), not a new cryptographic
primitive. This module is a local research tool, not an authority or KMS.
"""
from __future__ import annotations
from dataclasses import dataclass, field
from hashlib import sha256
from hmac import compare_digest
import json
import secrets
from struct import pack, unpack

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from .omega_graph_v2 import LabPermutationV2

MAGIC = b'MTO6\x01'
DOMAIN = b'maTumbo/OmegaShield/0.1\x00'
KEY_BYTES = 32
BLOCK_BYTES = 32
MAX_DATA = 64 * 1024
MAX_BODY = ((MAX_DATA + 4 + 31) // 32) * 32
HEADER_SIZE = len(MAGIC) + 32 + 12
MAX_ENVELOPE = HEADER_SIZE + MAX_BODY + 16
ROUNDS = 12

class ShieldError(ValueError):
    """Fail closed: no plaintext or sensitive error details."""


def _deny():
    return ShieldError('Omega-Shield request rejected')


def _valid_bytes(value, size):
    return type(value) is bytes and len(value) == size


@dataclass(frozen=True, slots=True)
class Binding:
    world: str
    world_version: str
    object_id: str
    region: str
    content_id: str
    revision: int
    source_revision: int

    def __post_init__(self):
        for value in (self.world, self.world_version, self.object_id, self.region, self.content_id):
            if (type(value) is not str or not 1 <= len(value) <= 256 or value.strip() != value
                or any(ord(c) < 32 or ord(c) == 127 for c in value)):
                raise _deny()
            try:
                value.encode('utf-8')
            except UnicodeError:
                raise _deny() from None
        for value in (self.revision, self.source_revision):
            if type(value) is not int or not 0 <= value <= 2**53-1:
                raise _deny()

    def encode(self):
        return json.dumps([self.world, self.world_version, self.object_id, self.region,
                           self.content_id, self.revision, self.source_revision],
                          ensure_ascii=True, separators=(',', ':')).encode('ascii')


def _mul(a, b):
    """GF(2^8), irreducible polynomial x^8+x^4+x^3+x+1 (0x11b)."""
    v = 0
    for _ in range(8):
        if b & 1:
            v ^= a
        a = ((a << 1) ^ (0x11b if a & 0x80 else 0)) & 255
        b >>= 1
    return v


def _inv(a):
    if not a:
        raise _deny()
    result, power, n = 1, a, 254
    while n:
        if n & 1:
            result = _mul(result, power)
        power = _mul(power, power)
        n >>= 1
    return result


@dataclass(frozen=True, slots=True)
class Share:
    envelope_id: bytes
    index: int
    data: bytes = field(repr=False)

    def __post_init__(self):
        if (not _valid_bytes(self.envelope_id, 32) or type(self.index) is not int
            or self.index not in (1, 2, 3) or not _valid_bytes(self.data, KEY_BYTES)):
            raise _deny()


def _split(key, envelope_id):
    # Each byte of the random coefficient is independently uniform, INCLUDING 0.
    # A single share gives no information about the uniformly random secret.
    coefficient = secrets.token_bytes(KEY_BYTES)
    return tuple(Share(envelope_id, i, bytes(s ^ _mul(c, i) for s,c in zip(key,coefficient)))
                 for i in (1,2,3))


def _combine(shares, envelope_id):
    if (not isinstance(shares, (tuple, list)) or not 2 <= len(shares) <= 3
        or any(type(s) is not Share or not compare_digest(s.envelope_id, envelope_id) for s in shares)
        or len({s.index for s in shares}) != len(shares)):
        raise _deny()
    a,b = shares[:2]
    inv = _inv(a.index ^ b.index)
    slope = bytes(_mul(x ^ y, inv) for x,y in zip(a.data,b.data))
    key = bytes(x ^ _mul(c,a.index) for x,c in zip(a.data,slope))
    if len(shares) == 3:
        c = shares[2]
        expected = bytes(x ^ _mul(s,c.index) for x,s in zip(key,slope))
        if not compare_digest(expected,c.data):
            raise _deny()
    return key


def _keys(key, envelope_id, context):
    # Domain-separated key material. AES key does not depend on graph output.
    raw = HKDF(algorithm=hashes.SHA256(), length=64, salt=envelope_id,
               info=DOMAIN + sha256(context).digest()).derive(key)
    return raw[:32],raw[32:]


def _transform(data, graph_key, header, context, *, reverse=False):
    result = bytearray()
    prefix = DOMAIN + b'graph-block\x00' + header + sha256(context).digest()
    for i in range(0,len(data),BLOCK_BYTES):
        tweak = sha256(prefix + pack('>I',i // BLOCK_BYTES)).digest()
        graph = LabPermutationV2(graph_key,tweak,rounds=ROUNDS)
        block = data[i:i+BLOCK_BYTES]
        result.extend(graph.reverse(block) if reverse else graph.forward(block))
    return bytes(result)


def seal(payload: bytes, binding: Binding) -> tuple[bytes, tuple[Share, Share, Share]]:
    """Generate fresh secret and nonce for every message. Return separately held shares.

    No caller-selected key/nonce/reduced-round parameters. The host must store
    shares independently and authorize retrieval; this function cannot do that.
    """
    if type(payload) is not bytes or len(payload) > MAX_DATA or type(binding) is not Binding:
        raise _deny()
    context = binding.encode()
    envelope_id = secrets.token_bytes(32)
    nonce = secrets.token_bytes(12)
    root = secrets.token_bytes(32)
    aes_key,graph_key = _keys(root,envelope_id,context)
    header = MAGIC + envelope_id + nonce
    framed = pack('>I',len(payload)) + payload
    framed += b'\x00' * (-len(framed) % BLOCK_BYTES)
    transformed = _transform(framed,graph_key,header,context)
    ciphertext = AESGCM(aes_key).encrypt(nonce,transformed,DOMAIN + header + context)
    return header + ciphertext, _split(root,envelope_id)


def open_sealed(envelope: bytes, shares, binding: Binding) -> bytes:
    """Authenticate before graph reversal or release; never fall back to plaintext."""
    if (type(binding) is not Binding or type(envelope) is not bytes
        or not HEADER_SIZE + BLOCK_BYTES + 16 <= len(envelope) <= MAX_ENVELOPE
        or envelope[:len(MAGIC)] != MAGIC
        or (len(envelope)-HEADER_SIZE-16) % BLOCK_BYTES):
        raise _deny()
    header = envelope[:HEADER_SIZE]
    envelope_id = header[len(MAGIC):len(MAGIC)+32]
    nonce = header[-12:]
    root = _combine(shares,envelope_id)
    context = binding.encode()
    aes_key,graph_key = _keys(root,envelope_id,context)
    try:
        transformed = AESGCM(aes_key).decrypt(nonce,envelope[HEADER_SIZE:],DOMAIN + header + context)
    except InvalidTag:
        raise _deny() from None
    framed = _transform(transformed,graph_key,header,context,reverse=True)
    n, = unpack('>I',framed[:4])
    if n > MAX_DATA or n > len(framed)-4 or len(framed) != ((n+4+31)//32)*32 or any(framed[4+n:]):
        raise _deny()
    return framed[4:4+n]
