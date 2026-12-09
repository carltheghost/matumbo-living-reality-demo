"""Check the portable public build against realistic current routes and boundaries."""
import importlib.util
import faulthandler
from pathlib import Path
import sys
import subprocess
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import build_pages


class PublicBuildTests(unittest.TestCase):
    def setUp(self):
        # If a runner's filesystem or subprocess stalls, preserve the actual
        # Python stack before the workflow deadline. This changes no gate.
        faulthandler.dump_traceback_later(30, repeat=True)
        self.addCleanup(faulthandler.cancel_dump_traceback_later)

    def fixture(self, root):
        for name, content in {
            "index.html": "<body>maTumbo</body>",
            "src/main.js": "export const ready = true;",
            "src/render/reality-25-bridge.js": "export {};",
            "vendor/vision/model.task": "local model fixture",
            "services/vivo/web/phone/index.html": "phone",
            "services/vivo/web/phone/bootstrap.mjs": "export {};",
            "vivo-phone-sw.js": "// service worker",
            "mobile-chrome.js": "// browser chrome",
            "vite.config.js": "PRIVATE CONFIGURATION",
            "internal.js": "PRIVATE SCRIPT",
            "scripts/provider_bridge.py": "PRIVATE SERVER",
            "src/.env": "PRIVATE HIDDEN FILE",
        }.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)

    def test_current_phone_and_models_ship_without_configuration_or_private_server(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "source"
            output = Path(temporary) / "public"
            self.fixture(root)
            with patch.object(build_pages, "ROOT", root):
                build_pages.build(output, progress=lambda stage: print("[public-build] " + stage, file=sys.stderr, flush=True))
            for name in ("services/vivo/web/phone/index.html", "services/vivo/web/phone/bootstrap.mjs",
                         "vivo-phone-sw.js", "vendor/vision/model.task", "mobile-chrome.js", "build.txt"):
                self.assertTrue((output / name).is_file(), name)
            for name in ("vite.config.js", "internal.js", "scripts/provider_bridge.py", "src/.env"):
                self.assertFalse((output / name).exists(), name)
            self.assertEqual((output / "index.html").read_text().count("reality-25-bridge.js"), 1)
            with patch.object(build_pages, "ROOT", root), self.assertRaisesRegex(ValueError, "empty"):
                build_pages.build(output)
            with patch.object(build_pages, "ROOT", root), self.assertRaisesRegex(ValueError, "separate"):
                build_pages.build(root / "services/vivo/web/export")

    def test_secret_file_in_a_public_source_blocks_the_package(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "source"
            self.fixture(root)
            (root / "src/credentials.json").write_text('{"fixture": true}')
            with patch.object(build_pages, "ROOT", root), self.assertRaisesRegex(ValueError, "credential scan failed"):
                build_pages.build(Path(temporary) / "public")

    def test_aliased_source_path_rejects_nested_output_before_copying(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "source"
            self.fixture(root)
            (Path(temporary) / "alias").mkdir()
            # Both names refer to the same directory. This exercises the
            # short/long Windows temp-path mismatch without requiring 8.3
            # names or symlink privileges on the test platform.
            alias = Path(temporary) / "alias" / ".." / "source"
            self.assertEqual(alias.resolve(), root.resolve())
            for folder in ("src", "vendor", "services/vivo/web"):
                output = alias / folder / "export"
                with self.subTest(folder=folder), patch.object(build_pages, "ROOT", alias), \
                        patch.object(build_pages.shutil, "copyfile", side_effect=AssertionError("Entered copy phase")) as copy:
                    with self.assertRaisesRegex(ValueError, "separate"):
                        build_pages.build(output)
                    copy.assert_not_called()
                self.assertFalse(output.exists())

    def test_unversioned_package_never_launches_git_discovery(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "source"
            self.fixture(root)
            with patch.object(build_pages, "ROOT", root), patch.object(build_pages.subprocess, "check_output") as git:
                build_pages.build(Path(temporary) / "public")
            git.assert_not_called()
            self.assertEqual((Path(temporary) / "public/build.txt").read_text(), "unversioned-local-package\n")

    def test_a_stalled_git_process_fails_the_versioned_build_with_a_deadline(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "source"
            self.fixture(root)
            (root / ".git").mkdir()
            stalled = subprocess.TimeoutExpired(["git", "rev-parse", "HEAD"], 5)
            with patch.object(build_pages, "ROOT", root), patch.object(build_pages.subprocess, "check_output", side_effect=stalled) as git:
                with self.assertRaisesRegex(ValueError, "revision lookup timed out"):
                    build_pages.build(Path(temporary) / "public")
            self.assertEqual(git.call_count, 1)
            self.assertEqual(git.call_args.kwargs["timeout"], 5)
            self.assertEqual(git.call_args.kwargs["stdin"], subprocess.DEVNULL)

    def test_worktree_metadata_keeps_the_exact_commit_in_the_public_receipt(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary) / "source"
            self.fixture(root)
            (root / ".git").write_text("gitdir: fixture-metadata\n")
            commit = "1" * 40
            with patch.object(build_pages, "ROOT", root), patch.object(build_pages.subprocess, "check_output", return_value=commit + "\n") as git:
                build_pages.build(Path(temporary) / "public")
            self.assertEqual(git.call_count, 1)
            self.assertEqual((Path(temporary) / "public/build.txt").read_text(), commit + "\n")


if __name__ == "__main__":
    unittest.main()
