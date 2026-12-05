#!/usr/bin/env python3
"""Build the same tracked public bundle for premerge proof and Pages deploy."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess

from verify_static_entrypoints import verify_entrypoints

ROOT_FILES = {"index.html", "favicon.svg", "vivo-phone-sw.js", "mobile-chrome.js"}
PUBLIC_PREFIXES = ("src/", "vendor/", "assets/", "public/", "services/vivo/web/")
OPTIONAL_REALITY_MARKER = '<script type="module">import("./src/render/reality-25-bridge.js?v=20260922-directional3").catch((error)=>{try{console.warn("[reality25] optional surface degraded:",error);}catch{}});</script>'


def build_static_site(source, output):
    source, output = Path(source).resolve(), Path(output).resolve()
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=source).decode().split("\0")
    tracked = [path for path in tracked if path]
    # An output argument must never remove the repository or any tracked source.
    if output == source or source.is_relative_to(output) or any((source / path).is_relative_to(output) for path in tracked):
        raise ValueError("Bundle output overlaps tracked source")
    missing = ROOT_FILES.difference(tracked)
    if missing:
        raise ValueError("Missing tracked public files: " + ", ".join(sorted(missing)))
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=source, text=True).strip()
    selected = [path for path in tracked if path in ROOT_FILES or path.startswith(PUBLIC_PREFIXES)
                or ("/" not in path and Path(path).suffix in {".css", ".html"})]
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    for relative in selected:
        original, target = source / relative, output / relative
        if original.is_symlink():
            raise ValueError(f"Public source must not be a symlink: {relative}")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(original, target)
    index = output / "index.html"
    html = index.read_text(encoding="utf-8")
    # Cache versions identify distinct browser modules. Preserve the existing
    # owner's import so bundling cannot install the same surface a second time.
    if not re.search(r'''import\(["']\./src/render/reality-25-bridge\.js(?:[?#][^"']*)?["']\)''', html):
        if "</body>" not in html:
            raise ValueError("Canonical index has no body closing tag")
        html = html.replace("</body>", OPTIONAL_REALITY_MARKER + "</body>")
    index.write_text(html, encoding="utf-8")
    (output / "health.txt").write_text("maTumbo Living Reality deployment\n", encoding="utf-8")
    (output / "build.txt").write_text(commit + "\n", encoding="utf-8")
    return {"commit": commit, "copied_files": len(selected), "entry_modules": verify_entrypoints(output)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--output", type=Path, default=Path("dist"))
    args = parser.parse_args()
    print(json.dumps(build_static_site(args.source, args.output), sort_keys=True))
