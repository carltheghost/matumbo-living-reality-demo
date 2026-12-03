#!/usr/bin/env python3
"""Dependency-free tests for the public bundle credential scanner."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from scan_public_bundle import scan_tree


class PublicBundleScanTests(unittest.TestCase):
    def test_clean_bundle_passes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "index.html").write_text("<h1>maTumbo</h1>", encoding="utf-8")
            (root / "app.js").write_text("const label = 'TUMBO-SIM';", encoding="utf-8")
            self.assertEqual(scan_tree(root), [])

    def test_private_key_is_detected_without_returning_value(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "bundle.js").write_text(
                "-----BEGIN PRIVATE KEY-----\\nnot-a-real-key",
                encoding="utf-8",
            )
            findings = scan_tree(root)
            self.assertEqual(findings, [("bundle.js", "private-key-pem")])

    def test_secret_file_names_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '.env.production').write_text('PLACEHOLDER=only', encoding='utf-8')
            (root / 'private.pem').write_text('not-a-real-certificate', encoding='utf-8')
            findings = scan_tree(root)
            self.assertEqual(
                findings,
                [('.env.production', 'secret-file-name'), ('private.pem', 'secret-file-name')],
            )

    def test_provider_and_github_tokens_are_detected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "app.js").write_text(
                "const a='sk-proj-" + "A" * 32 + "'; const b='ghp_" + "B" * 40 + "';",
                encoding="utf-8",
            )
            findings = scan_tree(root)
            self.assertEqual(
                findings,
                [("app.js", "openai-api-key"), ("app.js", "github-token")],
            )


if __name__ == "__main__":
    unittest.main()
