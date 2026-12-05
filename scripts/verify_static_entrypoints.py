#!/usr/bin/env python3
"""Check literal local module dependencies of the production HTML entrypoints.

This packaging check follows local script sources, static imports/re-exports,
and literal dynamic imports, including query strings and import-map aliases.
Remote URLs and computed imports remain the browser acceptance gate's job.
"""
import argparse
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

ENTRYPOINTS = ("index.html", "cast-receiver.html", "presentation-receiver.html")
IMPORTS = re.compile(
    r"(?:\b(?:import|export)\s+(?:[^;'\"`]*?\s+from\s*)?|\bimport\s*\(\s*)"
    r"(['\"])([^'\"\n]+)\1"
)


def module_references(source):
    source = re.sub(r"/\*[\s\S]*?\*/|(?m:^\s*//[^\n]*)", "", source)
    return [match.group(2) for match in IMPORTS.finditer(source)]


class EntryScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.sources, self.modules, self.imports = [], [], {}
        self.script_type, self.parts = None, []

    def handle_starttag(self, tag, attrs):
        if tag != "script":
            return
        attrs = dict(attrs)
        self.script_type, self.parts = attrs.get("type", ""), []
        if attrs.get("src"):
            self.sources.append(attrs["src"])

    def handle_data(self, data):
        if self.script_type is not None:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag != "script" or self.script_type is None:
            return
        source = "".join(self.parts)
        if self.script_type == "module":
            self.modules.extend(module_references(source))
        elif self.script_type == "importmap":
            self.imports.update(json.loads(source).get("imports", {}))
        self.script_type, self.parts = None, []


def verify_entrypoints(bundle):
    bundle = Path(bundle).resolve()
    errors, counts = [], {}
    for entry in ENTRYPOINTS:
        page = bundle / entry
        if not page.is_file():
            errors.append(f"Missing entrypoint: {entry}")
            continue
        parser = EntryScripts()
        parser.feed(page.read_text(encoding="utf-8"))
        visited, pending = set(), [(page, ref) for ref in parser.sources + parser.modules]
        while pending:
            importer, specifier = pending.pop()
            target, base = specifier, importer.parent
            if target in parser.imports:
                target, base = parser.imports[target], page.parent
            else:
                for alias in sorted(parser.imports, key=len, reverse=True):
                    if alias.endswith("/") and target.startswith(alias):
                        target, base = parser.imports[alias] + target[len(alias):], page.parent
                        break
            url = urlsplit(target)
            if url.scheme or url.netloc or not target.startswith((".", "/")):
                continue
            path = unquote(url.path)
            dependency = (bundle / path.lstrip("/") if path.startswith("/") else base / path).resolve()
            if not dependency.is_relative_to(bundle):
                errors.append(f"{entry}: {specifier} escapes the public bundle")
                continue
            if not dependency.is_file():
                errors.append(f"{entry}: {importer.relative_to(bundle)} imports missing {specifier}")
                continue
            if dependency in visited:
                continue
            visited.add(dependency)
            pending.extend((dependency, ref) for ref in module_references(dependency.read_text(encoding="utf-8")))
        counts[entry] = len(visited)
    if errors:
        raise ValueError("Public entry-module closure failed:\n" + "\n".join(sorted(set(errors))))
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    args = parser.parse_args()
    print(json.dumps({"entry_modules": verify_entrypoints(args.bundle)}, sort_keys=True))
