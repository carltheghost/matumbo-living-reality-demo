"""Research-only mixer revision. Removes v0.1's complement collision by design.

All mixer steps are bijections on 32-bit words: modular addition,
right-xorshift, rotation, and multiplication by odd constants modulo 2**32.
This property does not prove the full cipher secure.
"""
from .omega_graph import LabPermutation, WORD_MASK, _rot

VERSION = 'omega-graph-lab/0.2'
DOMAIN = b'maTumbo/OmegaGraph/LAB/0.2\x00'
MODULUS = 1 << 32
C1 = (0x9E3779B1, 0x85EBCA77)
C2 = (0xC2B2AE3D, 0x27D4EB2F)
INV1 = tuple(pow(c,-1,MODULUS) for c in C1)
INV2 = tuple(pow(c,-1,MODULUS) for c in C2)


def _parameters(r,pair,lane):
    return (5+(7*r+5*pair+11*lane)%12,
            1+(13*r+3*pair+7*lane)%31,
            7+(3*r+11*pair+5*lane)%10)


def mix_v2(x,k,r,pair,lane):
    s,t,u = _parameters(r,pair,lane)
    x = (x+k)&WORD_MASK
    x ^= x >> s
    x = _rot(x,t)
    x = (x*C1[lane])&WORD_MASK
    x ^= x >> u
    x = (x*C2[lane])&WORD_MASK
    return x ^ (x >> 16)


def _unshift(y,s):
    x = y
    for i in range(s,32,s):
        x ^= y >> i
    return x


def inverse_mix_v2(x,k,r,pair,lane):
    """Exact inverse used to audit local mixer bijectivity."""
    s,t,u = _parameters(r,pair,lane)
    x = _unshift(x,16)
    x = (x*INV2[lane])&WORD_MASK
    x = _unshift(x,u)
    x = (x*INV1[lane])&WORD_MASK
    x = _rot(x,32-t)
    x = _unshift(x,s)
    return (x-k)&WORD_MASK


class LabPermutationV2(LabPermutation):
    __slots__ = ()
    domain = DOMAIN
    _mix_word = staticmethod(mix_v2)
