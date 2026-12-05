"""Research-only Ω-Graph correctness checks; not cryptographic security tests."""

import unittest

from crypto_lab.omega_graph import LabPermutation
from crypto_lab.omega_graph_v2 import (
    LabPermutationV2,
    inverse_mix_v2,
    mix_v2,
)


KEY = bytes(range(32))
TWEAK = bytes(range(32, 64))
BLOCK = bytes(range(64, 96))


class OmegaGraphResearchTests(unittest.TestCase):
    def test_v01_known_answer_and_reversal(self):
        graph = LabPermutation(KEY, TWEAK)
        ciphertext = graph.forward(BLOCK)
        self.assertEqual(
            ciphertext.hex(),
            "f2d1dc09f36cdc40f92350d9a8af91a0687ad5a0b70b5b94a9d7a89ad9d13327",
        )
        self.assertEqual(graph.reverse(ciphertext), BLOCK)

    def test_v02_known_answer_and_reversal(self):
        graph = LabPermutationV2(KEY, TWEAK)
        ciphertext = graph.forward(BLOCK)
        self.assertEqual(
            ciphertext.hex(),
            "b08df50500038a8ca0e88399a60d0230c3b72e9925675198e85d36401acdac55",
        )
        self.assertEqual(graph.reverse(ciphertext), BLOCK)

    def test_reduced_round_prefixes_are_reversible(self):
        for rounds in (1, 2, 3, 6, 8, 12, 24):
            graph = LabPermutationV2(KEY, TWEAK, rounds=rounds)
            self.assertEqual(graph.reverse(graph.forward(BLOCK)), BLOCK)

    def test_v02_word_mixer_has_its_defined_inverse(self):
        samples = (0, 1, 0x7FFFFFFF, 0xFFFFFFFF, 0x12345678)
        for rounds in range(12):
            for pair in range(4):
                for lane in (0, 1):
                    key_word = (rounds * 0x1020304 + pair * 0x12345 + lane) & 0xFFFFFFFF
                    for word in samples:
                        mixed = mix_v2(word, key_word, rounds, pair, lane)
                        self.assertEqual(
                            inverse_mix_v2(mixed, key_word, rounds, pair, lane),
                            word,
                        )


if __name__ == "__main__":
    unittest.main()
