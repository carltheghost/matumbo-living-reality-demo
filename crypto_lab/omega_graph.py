"""Morphogenic Cipher Omega / graph prototype 0.1.

RESEARCH ONLY: an unauthenticated, tweakable 256-bit permutation.
Never use for real data, never replace the v0.4 production candidate.
No encryption mode, network interface, key storage or file encryption API.
"""
from hashlib import shake_256
from struct import pack, unpack

VERSION = 'omega-graph-lab/0.1'
WORD_MASK = (1 << 32) - 1
BLOCK_BYTES = KEY_BYTES = TWEAK_BYTES = 32
DEFAULT_ROUNDS = 12
# Each round matches all eight vertices along an edge of a binary cube.
# Cycle axes so disturbances can travel across all eight words.
AXES = (1, 2, 4)
DOMAIN = b'maTumbo/OmegaGraph/LAB/0.1\x00'


def _bytes32(value, name):
    if type(value) is not bytes or len(value) != 32:
        raise ValueError(f'{name} must be exactly 32 bytes')
    return value


def _rot(x, n):
    return ((x << n) | (x >> (32 - n))) & WORD_MASK


def _mix(x, k, r, pair, lane):
    # Experimental nonlinear ARX + odd-constant multiplication.
    # This construction is NOT a reviewed cryptographic primitive.
    s = 1 + (7*r + 5*pair + 11*lane) % 31
    t = 1 + (13*r + 3*pair + 7*lane) % 31
    x = (x + k) & WORD_MASK
    x ^= _rot(x, s)
    x = (x * (0x9E3779B1 if lane == 0 else 0x85EBCA77)) & WORD_MASK
    return (x ^ _rot(x, t) ^ (x >> 16)) & WORD_MASK


def round_edges(r):
    if type(r) is not int or r < 0:
        raise ValueError('round index must be a nonnegative integer')
    mask = AXES[r % 3]
    edges = tuple((i, i ^ mask) for i in range(8) if not (i & mask))
    # Reverse orientation every complete tour of the cube axes.
    return tuple((b, a) for a, b in edges) if (r // 3) % 2 else edges


class LabPermutation:
    """One-block laboratory object. Explicit public context tweak required.

    SHAKE256 is a standard component used for round-key derivation; the
    proposed graph schedule and reversible couplings are the experiment.
    Round counts below 12 are exposed ONLY for reduced-round attacks.
    Reduced-round variants use the same initial round keys as the full
    variant so the experiments examine true prefixes.
    """
    __slots__ = ('_keys', 'rounds')
    domain = DOMAIN
    _mix_word = staticmethod(_mix)

    def __init__(self, key, tweak, *, rounds=DEFAULT_ROUNDS):
        _bytes32(key, 'key')
        _bytes32(tweak, 'tweak')
        if type(rounds) is not int or not 1 <= rounds <= 24:
            raise ValueError('rounds must be an integer from 1 to 24')
        self.rounds = rounds
        raw = shake_256(self.domain + key + tweak).digest(rounds * 32)
        self._keys = unpack('<' + 'I' * (8 * rounds), raw)

    def forward(self, block):
        state = list(unpack('<8I', _bytes32(block, 'block')))
        for r in range(self.rounds):
            for p, (i, j) in enumerate(round_edges(r)):
                a, b = state[i], state[j]
                a = (a + self._mix_word(b, self._keys[8*r+2*p], r, p, 0)) & WORD_MASK
                b ^= self._mix_word(a, self._keys[8*r+2*p+1], r, p, 1)
                state[i], state[j] = a, b
        return pack('<8I', *state)

    def reverse(self, block):
        state = list(unpack('<8I', _bytes32(block, 'block')))
        for r in range(self.rounds-1, -1, -1):
            for p, (i, j) in enumerate(round_edges(r)):
                a, b = state[i], state[j]
                b ^= self._mix_word(a, self._keys[8*r+2*p+1], r, p, 1)
                a = (a - self._mix_word(b, self._keys[8*r+2*p], r, p, 0)) & WORD_MASK
                state[i], state[j] = a, b
        return pack('<8I', *state)
