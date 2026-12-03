#!/usr/bin/env python3
"""Fail closed when credential-shaped material appears in the public Pages bundle.

This scans the exact dist directory after it is assembled. It never prints a
matched value; diagnostics contain only a relative path and detector name.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

PATTERNS = (
    ("private-key-pem", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----")),
    ("openai-api-key", re.compile(r"\bsk-(?:proj|live|svcacct)-[A-Za-z0-9_-]{20,}\b")),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("slack-token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{20,}\b")),
    ("jev-live-token", re.compile(r"\bjv_live_[A-Za-z0-9_-]{20,}\b")),
    ("stripe-secret", re.compile(r"\bsk_live_[A-Za-z0-9]{20,}\b")),
)


def scan_tree(root: Path) -> list[tuple[str, str]]:
    root = root.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("public bundle path must be a directory")
    findings: list[tuple[str, str]] = []
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or not path.is_file():
            continue
        try:
            if path.stat().st_size > 20 * 1024 * 1024:
                findings.append((path.relative_to(root).as_posix(), "oversized-file"))
                continue
            raw = path.read_bytes()
        except OSError:
            findings.append((path.relative_to(root).as_posix(), "unreadable-file"))
            continue
        if b"\x00" in raw:
            continue
        try:
            content = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        relative = path.relative_to(root).as_posix()
        for name, pattern in PATTERNS:
            if pattern.search(content):
                findings.append((relative, name))
    return findings


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: scan_public_bundle.py DIST_DIRECTORY", file=sys.stderr)
        return 2
    try:
        findings = scan_tree(Path(argv[1]))
    except (OSError, ValueError) as error:
        print(f"public bundle scan unavailable: {type(error).__name__}", file=sys.stderr)
        return 2
    if findings:
        for path, detector in findings:
            print(f"SECRET-LIKE MATERIAL: {path} [{detector}]")
        return 1
    print("Public bundle credential scan passed; no credential-shaped values found.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
