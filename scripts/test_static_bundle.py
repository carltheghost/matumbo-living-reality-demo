#!/usr/bin/env python3
"""Packaging regressions independent of the live browser's network timing."""
from pathlib import Path
import subprocess
import tempfile
import unittest

from build_static_site import build_static_site, OPTIONAL_REALITY_MARKER
from verify_static_entrypoints import ENTRYPOINTS, verify_entrypoints


class StaticBundleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def write(self, root, relative, content):
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def pages(self, root, body):
        for page in ENTRYPOINTS:
            self.write(root, page, "<!doctype html><body>" + body + "</body>")

    def test_missing_query_bearing_dynamic_entry_import_is_rejected(self):
        self.pages(self.root, '<script type="module">await import("./mobile-chrome.js?v=phone#boot");</script>')
        with self.assertRaisesRegex(ValueError, r"missing ./mobile-chrome\.js\?v=phone#boot"):
            verify_entrypoints(self.root)
        self.write(self.root, "mobile-chrome.js", "export const ready = true;")
        self.assertEqual(set(verify_entrypoints(self.root)), set(ENTRYPOINTS))

    def test_receiver_entry_graph_resolves_local_sources_import_maps_and_transitive_imports(self):
        self.pages(self.root, '<script type="importmap">{"imports":{"three":"./vendor/three.js"}}</script>'
                   '<script type="module" src="./src/entry.js?receiver=1"></script>')
        self.write(self.root, "src/entry.js", 'import "three"; export {ready} from "./child.js?revision=2";')
        self.write(self.root, "vendor/three.js", "export const three = true;")
        with self.assertRaisesRegex(ValueError, r"src/entry\.js imports missing ./child\.js"):
            verify_entrypoints(self.root)
        self.write(self.root, "src/child.js", 'export const ready = true; import("https://example.invalid/optional.js");')
        self.assertTrue(all(count == 3 for count in verify_entrypoints(self.root).values()))
        (self.root / "src/entry.js").unlink()
        with self.assertRaisesRegex(ValueError, r"cast-receiver\.html.*missing ./src/entry\.js"):
            verify_entrypoints(self.root)

    def test_build_preserves_public_bytes_and_excludes_private_and_untracked_files(self):
        source, output = self.root / "source", self.root / "dist"
        self.pages(source, '<script type="module">import("./mobile-chrome.js?v=phone");</script>')
        public = {"mobile-chrome.js": "export const phone = true;", "favicon.svg": "<svg/>",
                  "vivo-phone-sw.js": "// phone worker", "src/render/reality-25-bridge.js": "// optional",
                  "assets/avatar/fluffy-body-template.webp": "authored avatar fixture",
                  "public/voice/manifest.json": '{"fixture":true}',
                  "services/vivo/web/phone/fixture.js": "export const phone = true;"}
        for path, content in public.items():
            self.write(source, path, content)
        self.write(source, "private-owner.txt", "private source")
        self.write(source, "scripts/private.py", "private source")
        subprocess.run(["git", "init", "--quiet", str(source)], check=True)
        subprocess.run(["git", "add", "."], cwd=source, check=True)
        subprocess.run(["git", "-c", "user.name=Bundle Test", "-c", "user.email=bundle@example.invalid",
                        "commit", "--quiet", "-m", "fixture"], cwd=source, check=True)
        self.write(source, "src/untracked-private.js", "private untracked source")
        report = build_static_site(source, output)
        for path, content in public.items():
            self.assertEqual((output / path).read_text(), content)
        for excluded in ["private-owner.txt", "scripts", ".git", "src/untracked-private.js"]:
            self.assertFalse((output / excluded).exists(), excluded)
        self.assertEqual((output / "build.txt").read_text().strip(), report["commit"])
        self.assertEqual((output / "health.txt").read_text(), "maTumbo Living Reality deployment\n")
        self.assertEqual((output / "index.html").read_text().count(OPTIONAL_REALITY_MARKER), 1)
        with self.assertRaisesRegex(ValueError, "overlaps tracked source"):
            build_static_site(source, source / "src")

    def test_existing_optional_bridge_keeps_one_module_identity_across_cache_versions(self):
        for index, specifier in enumerate(("./src/render/reality-25-bridge.js",
                                          "./src/render/reality-25-bridge.js?v=20261204-reviewed#native")):
            with self.subTest(specifier=specifier):
                source, output = self.root / f"source-{index}", self.root / f"dist-{index}"
                marker = f'<script type="module">import("{specifier}");</script>'
                self.pages(source, marker)
                for path in ("mobile-chrome.js", "favicon.svg", "vivo-phone-sw.js",
                             "src/render/reality-25-bridge.js"):
                    self.write(source, path, "// fixture")
                subprocess.run(["git", "init", "--quiet", str(source)], check=True)
                subprocess.run(["git", "add", "."], cwd=source, check=True)
                subprocess.run(["git", "-c", "user.name=Bundle Test", "-c", "user.email=bundle@example.invalid",
                                "commit", "--quiet", "-m", "fixture"], cwd=source, check=True)
                build_static_site(source, output)
                html = (output / "index.html").read_text()
                self.assertIn(marker, html)
                self.assertEqual(html.count("reality-25-bridge.js"), 1)


if __name__ == "__main__":
    unittest.main()
