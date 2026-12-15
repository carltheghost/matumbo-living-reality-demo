"""Exercise real v13 -> v14 -> v16 -> v17 -> v18 -> v23 -> v24 -> v25 -> v45 -> v46 -> v47 -> v48 service-worker upgrades.

The test serves eleven deployments from one origin. The historical deployments
are extracted from pinned repository commits, so the v13 shell is the actual
pre-house-pool release, the v14 shell is the actual house-pool release, and
the v16 shell is the exact historical v16 release. The v17 shell is the exact
deployed current-main base before the phone-route repair, v18 is the exact
deployed shell after that repair, v23 is the last deployed shell before the material-contact repair, and v24 is the pinned pre-Station shell, and v25 is the pinned pre-mission shell, v45 is the exact reviewed pre-Creator integration, v46 is the pinned pre-reconciliation shell, v47 is the pre-forecast shell and v48 is current. It verifies
each cache before poisoning it, retires every cache,
creates and preserves a house-pool contribution, and reopens the phone route
offline after each upgrade.
"""

from __future__ import annotations

import io
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from playwright.sync_api import BrowserContext, Page, sync_playwright


SCOPE_PATH = "/services/vivo/web/"
V13_CACHE = "vivo-phone-shell-2026-10-13-v13"
V14_CACHE = "vivo-phone-shell-2026-10-13-v14"
V16_CACHE = "vivo-phone-shell-2026-10-13-v16"
V17_CACHE = "vivo-phone-shell-2026-10-13-v17"
V18_CACHE = "vivo-phone-shell-2026-10-13-v18"
V23_CACHE = "vivo-phone-shell-2026-10-20-v23"
V24_CACHE = "vivo-phone-shell-2026-11-26-v24"
V25_CACHE = "vivo-phone-shell-2026-11-26-v25"
V45_CACHE = "vivo-phone-shell-2026-12-04-v45"
V46_CACHE = "vivo-phone-shell-2026-12-04-v46"
V47_CACHE = "vivo-phone-shell-2026-12-09-v47"
V48_CACHE = "vivo-phone-shell-2026-12-15-v48"
HISTORICAL_V47_COMMIT = "9dd53f2e558b9415b1ed02f5b1e151706e8b2506"
HISTORICAL_V46_COMMIT = "7dc65d699f902db17b5ea8a494febb665c22795b"
HISTORICAL_V45_COMMIT = "5eb8ad6522d4cd28cb1b9720a4f2133dd5d76180"
HISTORICAL_V25_COMMIT = "2f5c12a03283e0b88e1e9b2d1c642b7b99f990cf"
HISTORICAL_V24_COMMIT = "916408af6fbd1915934b81a28f469859eeaf9f8c"
HISTORICAL_V23_COMMIT = "32da5554af9f39678a8712a39acaf9951d5248fb"
HISTORICAL_V13_COMMIT = "9f17fac9fd3b5a97ca528c5c1b3bf6abf97ac647"
HISTORICAL_V14_COMMIT = "a8d5e021671f3c77fc4e3619c1c9e94aee35a892"
HISTORICAL_V16_COMMIT = "6835db79f863094a93ad4a869ed137cbbdf03f83"
HISTORICAL_V17_COMMIT = "0ef4d059d94f71d484b51f7f9b45e455402e56b1"
HISTORICAL_V18_COMMIT = "5db25c5cd44ea68cee7573bd38b5cc7bfdf6322f"
HISTORICAL_WEB_PREFIX = "services/vivo/web"
ECONOMY_ENTRY_PATH = "phone/economy-entry.mjs"
MANIFEST_PATH = "phone/vendor/economy/manifest.json"
OVERVIEW_PATH = "phone/vendor/economy/src/domains/token-economy-overview.js"
STORE_PATH = "phone/vendor/economy/src/domains/token-store.js"
PANEL_PATH = "phone/vendor/economy/src/render/simulated-economy-panel.js"
MODEL_PATH = "phone/vendor/economy/src/domains/simulated-economy.js"
TOKEN_CONFIG_PATH = "phone/vendor/economy/src/domains/token-config.js"
TOKEN_POLICY_PATH = "phone/vendor/economy/src/domains/token-supply-policy.js"
CACHE_ASSERT_PATHS = [
    ECONOMY_ENTRY_PATH,
    MANIFEST_PATH,
    OVERVIEW_PATH,
    STORE_PATH,
    PANEL_PATH,
    MODEL_PATH,
]
CHANGED_SHELL_PATHS = [
    "phone/bootstrap.mjs",
    "phone/companion.mjs",
    "phone/economy-entry.mjs",
    "phone/index.html",
    "phone/phone-world.css",
    "phone/static-shared.js",
]
V16_TO_V17_ASSERT_PATHS = [*CACHE_ASSERT_PATHS, *CHANGED_SHELL_PATHS]
V17_TO_V18_ASSERT_PATHS = V16_TO_V17_ASSERT_PATHS
V18_TO_V23_ASSERT_PATHS = [
    *V17_TO_V18_ASSERT_PATHS,
    "phone/projection-parameters.mjs",
    TOKEN_CONFIG_PATH,
    TOKEN_POLICY_PATH,
]


V23_TO_V24_ASSERT_PATHS = [*V18_TO_V23_ASSERT_PATHS, "phone/material-input-runtime.mjs"]
V24_TO_V25_ASSERT_PATHS = [*V23_TO_V24_ASSERT_PATHS, "phone/native-host.mjs", "phone/station-face.mjs", "phone/continuity-face.mjs", "phone/strategy-face.mjs"]

V25_TO_V45_ASSERT_PATHS = [*V24_TO_V25_ASSERT_PATHS, "phone/field-lab.html",
    "phone/ai-accounts-panel.mjs", "phone/constructive-memory.mjs",
    "phone/constructive-memory-agent.mjs", "phone/convergence-adapter.mjs", "phone/task-continuity.mjs", "phone/mission-graph.mjs", "phone/mission-orchestrator.mjs", "phone/mission-planner.mjs", "phone/mission-recovery.mjs", "phone/mission-experience.mjs", "phone/mission-recall.mjs", "phone/mission-associations.mjs", "phone/mission-forecast.mjs", "phone/mission-scenarios.mjs", "phone/mission-strategy.mjs", "phone/mission-critic.mjs", "phone/mission-experiment.mjs", "phone/mission-policy-trials.mjs", "phone/github-agent.mjs",
    "phone/social-room.mjs", "phone/social-room-panel.mjs"]

V45_TO_V46_ASSERT_PATHS = [*V25_TO_V45_ASSERT_PATHS, "phone/vendor/economy/src/domains/token.js"]
V46_TO_V47_EXISTING_PATHS = [*V45_TO_V46_ASSERT_PATHS, "phone/projection.mjs"]
PROJECTION_ROUTE_PATH = "phone/canonical-projection-route.mjs"
V46_TO_V47_ASSERT_PATHS = [*V46_TO_V47_EXISTING_PATHS, PROJECTION_ROUTE_PATH]

class DeploymentServer(ThreadingHTTPServer):
    deployment_root: Path


class DeploymentHandler(SimpleHTTPRequestHandler):
    server: DeploymentServer

    def translate_path(self, path: str) -> str:
        relative_url = urlsplit(path).path
        if not relative_url.startswith(SCOPE_PATH):
            return str(self.server.deployment_root / "__missing__")
        relative = relative_url[len(SCOPE_PATH):].lstrip("/")
        candidate = (self.server.deployment_root / relative).resolve()
        root = self.server.deployment_root.resolve()
        if candidate != root and root not in candidate.parents:
            return str(root / "__missing__")
        return str(candidate)

    def end_headers(self) -> None:
        # The deployment switch must be visible to registration.update().
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, _format: str, *_args: Any) -> None:
        return


def set_deployment(server: DeploymentServer, root: Path) -> None:
    server.deployment_root = root


def wait_for_local(page: Page, route: str) -> None:
    page.goto(route, wait_until="domcontentloaded")
    page.wait_for_selector("#enterPhoneLocal")
    page.get_by_role("button", name="Enter local Vivo").click()
    page.wait_for_function("Boolean(window.VivaPhoneEngine && window.VivaPhoneEngine.active)")
    context = page.locator(".vivo-companion-world-context")
    if not context.evaluate("node => node.open"):
        page.locator(".vivo-companion-world-context > summary").click()
    page.wait_for_function("document.querySelector('.vivo-companion-world-context')?.open === true")
    field_selection = page.locator("#phoneFieldEntity")
    if field_selection.locator("option").count() > 1:
        next_option = field_selection.locator("option").nth(1)
        next_label = next_option.inner_text().split(" · ", 1)[0]
        field_selection.select_option(next_option.get_attribute("value"))
        page.wait_for_function(
            "name => document.querySelector('#phoneEconomyTrigger')?.textContent.includes(name)",
            arg=next_label,
        )
    page.wait_for_selector("#phoneEconomyContext:not([hidden])")
    page.wait_for_function("document.querySelector('#phoneEconomyStatus')?.textContent.includes('TUMBO-SIM')")


def wait_for_committed(page: Page, require_current_audit: bool = True) -> None:
    page.wait_for_timeout(350)
    page.wait_for_function("!document.querySelector('#simulated-economy-panel')?.dataset.busy")
    page.wait_for_function("document.querySelector('.sim-economy-status')?.textContent.includes('Committed')")
    if require_current_audit:
        page.wait_for_function(
            "document.querySelector('.token-economy-overview-host')?.dataset.auditState === 'current'"
        )


def economy_state(page: Page) -> dict[str, Any]:
    return page.evaluate(
        """
        async () => {
          const model = window.__vivoPhoneSimulatedEconomyOwner?.model;
          const pool = model?.housePools({owner: 'you'})?.find(row => row.name === 'Upgrade pool');
          const envelope = await window.VivaPhoneEngine?.snapshot?.();
          return {
            worldId: envelope?.snapshot?.worldId,
            eyeId: envelope?.currentEyeId,
            branchId: envelope?.branchId,
            storageStatus: model?.storageStatus,
            availableTumbo: model?.balances('you')?.available?.TUMBO,
            pool: pool && {
              id: pool.id,
              totalUnits: pool.totalUnits,
              revision: pool.revision,
              contributions: pool.contributions.map(row => ({
                id: row.id,
                status: row.status,
                amountFluff: row.amountFluff,
                reserveReceiptId: row.reserveReceiptId,
                releaseReceiptId: row.releaseReceiptId,
              })),
            },
            receiptIds: model?.receipts({limit: 500})?.filter(row => row.links?.poolId).map(row => row.id),
          };
        }
        """
    )


def open_and_create_pool(page: Page, require_current_audit: bool = True) -> dict[str, Any]:
    page.locator("#phoneEconomyTrigger").click()
    page.wait_for_selector("#simulated-economy-panel:not([hidden])")
    page.locator('[data-action="tab:house-pool"]').click()
    page.locator("#sim-economy-house-pool-name").fill("Upgrade pool")
    page.locator("#sim-economy-house-pool-capacity").fill("3000")
    page.locator('[data-action="house-pool:create"]').click()
    if require_current_audit:
        page.wait_for_function(
            "document.querySelector('.token-economy-overview-host')?.dataset.auditState === 'pending'"
        )
        assert "pending" in page.locator(".token-economy-overview-audit").inner_text().lower()
    wait_for_committed(page, require_current_audit=require_current_audit)
    page.locator("#sim-economy-house-pool-amount").fill("750")
    page.locator('[data-action="house-pool:reserve"]').click()
    wait_for_committed(page, require_current_audit=require_current_audit)
    state = economy_state(page)
    assert state["storageStatus"] == "persisted-local-snapshot", state
    assert state["pool"]["totalUnits"] == 750, state
    assert state["pool"]["contributions"][0]["status"] == "reserved", state
    assert state["receiptIds"], state
    if require_current_audit:
        overview_text = page.locator(".token-economy-overview").inner_text()
        assert "Overall accounting" in overview_text and "healthy" in overview_text, overview_text
    return state


def cache_snapshot(page: Page, cache_name: str, paths: list[str]) -> dict[str, Any]:
    return page.evaluate(
        """
        async ([cacheName, assetPaths]) => {
          const cache = await caches.open(cacheName);
          const result = {};
          for (const assetPath of assetPaths) {
            const response = await cache.match(new URL(assetPath, location.origin + '/services/vivo/web/'));
            result[assetPath] = response ? await response.text() : null;
          }
          return {names: await caches.keys(), assets: result};
        }
        """,
        [cache_name, paths],
    )


def make_historical_deployment(repo_root: Path, temp_root: Path, directory: str, commit: str, cache_name: str) -> Path:
    """Extract an exact historical web tree instead of copying current assets."""
    archive = subprocess.run(
        ["git", "-C", str(repo_root), "archive", "--format=tar", commit, HISTORICAL_WEB_PREFIX],
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    deployment_root = temp_root / directory
    prefix = Path(HISTORICAL_WEB_PREFIX)
    with tarfile.open(fileobj=io.BytesIO(archive.stdout), mode="r:") as fixture:
        for member in fixture.getmembers():
            if not member.isfile():
                continue
            member_path = Path(member.name)
            try:
                relative = member_path.relative_to(prefix)
            except ValueError as error:
                raise AssertionError(f"historical fixture escaped {HISTORICAL_WEB_PREFIX}: {member.name}") from error
            target = deployment_root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            source = fixture.extractfile(member)
            if source is None:
                raise AssertionError(f"historical fixture member was not readable: {member.name}")
            target.write_bytes(source.read())
    worker = deployment_root / "vivo-sw.js"
    assert worker.is_file(), f"historical {commit} fixture omitted vivo-sw.js"
    assert cache_name in worker.read_text(encoding="utf-8"), (
        f"historical {commit} worker is not pinned to {cache_name}"
    )
    return deployment_root


def mark_legacy_cache(
    page: Page,
    cache_name: str,
    marker: str,
    paths: list[str] = CACHE_ASSERT_PATHS,
) -> dict[str, Any]:
    page.evaluate(
        """
        async ([cacheName, assetPaths, legacyMarker]) => {
          const cache = await caches.open(cacheName);
          for (const assetPath of assetPaths) {
            const url = new URL(assetPath, location.origin + '/services/vivo/web/');
            await cache.put(new Request(url), new Response(`${legacyMarker} ${assetPath}`, {
              headers: {'Content-Type': 'text/javascript'}
            }));
          }
        }
        """,
        [cache_name, paths, marker],
    )
    legacy = cache_snapshot(page, cache_name, paths)
    assert all(marker in value for value in legacy["assets"].values()), legacy
    return legacy


def wait_for_upgrade(
    page: Page,
    old_cache: str,
    new_cache: str,
    paths: list[str] = CACHE_ASSERT_PATHS,
) -> dict[str, Any]:
    page.evaluate(
        """
        async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          if (!registration) throw new Error('missing service-worker registration');
          await registration.update();
        }
        """
    )
    upgraded = page.evaluate(
        """
        async ([oldCache, newCache, assetPaths]) => {
          const deadline = Date.now() + 20_000;
          while (Date.now() < deadline) {
            const names = await caches.keys();
            if (names.includes(newCache) && !names.includes(oldCache)) {
              const cache = await caches.open(newCache);
              const assets = {};
              for (const assetPath of assetPaths) {
                const response = await cache.match(new URL(assetPath, location.origin + '/services/vivo/web/'));
                assets[assetPath] = response ? await response.text() : null;
              }
              return {names, assets};
            }
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          throw new Error(`service-worker upgrade did not retire ${oldCache}`);
        }
        """,
        [old_cache, new_cache, paths],
    )
    assert old_cache not in upgraded["names"], upgraded
    assert new_cache in upgraded["names"], upgraded
    assert "house-pool:create" in upgraded["assets"][PANEL_PATH], upgraded
    assert "createHousePool" in upgraded["assets"][MODEL_PATH], upgraded
    return upgraded


def expected_cached_assets(web_root: Path, paths: list[str] = CACHE_ASSERT_PATHS) -> dict[str, str]:
    return {
        asset_path: (web_root / asset_path).read_text(encoding="utf-8")
        for asset_path in paths
    }


def assert_exact_cached_assets(upgraded: dict[str, Any], expected: dict[str, str]) -> None:
    assert upgraded["assets"] == expected, {
        asset_path: {
            "expectedLength": len(expected[asset_path]),
            "actualLength": len(upgraded["assets"].get(asset_path) or ""),
            "exact": upgraded["assets"].get(asset_path) == expected[asset_path],
        }
        for asset_path in expected
        if upgraded["assets"].get(asset_path) != expected[asset_path]
    }


def reopen_pool_offline(page: Page, route: str, expected: dict[str, Any]) -> dict[str, Any]:
    page.reload(wait_until="domcontentloaded")
    wait_for_local(page, route)
    page.locator("#phoneEconomyTrigger").click()
    page.wait_for_selector("#simulated-economy-panel:not([hidden])")
    page.locator('[data-action="tab:house-pool"]').click()
    page.wait_for_selector("#sim-economy-house-pool-capacity")
    assert not page.locator('[data-action="house-pool:commit"]').count()
    pool_text = page.locator(".sim-economy-house-pool-card").filter(has_text="Upgrade pool").inner_text()
    assert "RESERVED" in pool_text, pool_text
    assert "Receipt ·" in pool_text, pool_text
    after = economy_state(page)
    assert after["storageStatus"] in {"restored-local-snapshot", "restored-canonical-snapshot", "persisted-local-snapshot"}, after
    assert after["availableTumbo"] == expected["availableTumbo"], {"expected": expected, "after": after}
    assert after["eyeId"] == expected["eyeId"], {"expected": expected, "after": after}
    assert after["pool"] == expected["pool"], {"expected": expected, "after": after}
    assert set(expected["receiptIds"]).issubset(after["receiptIds"]), {"expected": expected, "after": after}
    return after


def run() -> dict[str, Any]:
    repo_root = Path(__file__).resolve().parents[5]
    web_root = repo_root / "services" / "vivo" / "web"
    with tempfile.TemporaryDirectory(prefix="vivo-sw-upgrade-") as temporary:
        temporary_root = Path(temporary)
        v13_root = make_historical_deployment(repo_root, temporary_root, "v13", HISTORICAL_V13_COMMIT, V13_CACHE)
        v14_root = make_historical_deployment(repo_root, temporary_root, "v14", HISTORICAL_V14_COMMIT, V14_CACHE)
        v16_root = make_historical_deployment(repo_root, temporary_root, "v16", HISTORICAL_V16_COMMIT, V16_CACHE)
        v17_root = make_historical_deployment(repo_root, temporary_root, "v17", HISTORICAL_V17_COMMIT, V17_CACHE)
        v18_root = make_historical_deployment(repo_root, temporary_root, "v18", HISTORICAL_V18_COMMIT, V18_CACHE)
        v23_root = make_historical_deployment(repo_root, temporary_root, "v23", HISTORICAL_V23_COMMIT, V23_CACHE)
        v24_root = make_historical_deployment(repo_root, temporary_root, "v24", HISTORICAL_V24_COMMIT, V24_CACHE)
        v25_root = make_historical_deployment(repo_root, temporary_root, "v25", HISTORICAL_V25_COMMIT, V25_CACHE)
        v45_root = make_historical_deployment(repo_root, temporary_root, "v45", HISTORICAL_V45_COMMIT, V45_CACHE)
        v46_root = make_historical_deployment(repo_root, temporary_root, "v46", HISTORICAL_V46_COMMIT, V46_CACHE)
        v47_root = make_historical_deployment(repo_root, temporary_root, "v47", HISTORICAL_V47_COMMIT, V47_CACHE)
        server = DeploymentServer(("127.0.0.1", 0), DeploymentHandler)
        set_deployment(server, v13_root)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        route = f"http://127.0.0.1:{server.server_port}{SCOPE_PATH}phone/"
        page_errors: list[str] = []
        browser = None
        try:
            with sync_playwright() as playwright:
                executable = os.environ.get("VIVO_CHROMIUM_PATH") or shutil.which("chromium") or shutil.which("chromium-browser")
                launch_options = {"headless": True}
                if executable:
                    launch_options["executable_path"] = executable
                browser = playwright.chromium.launch(**launch_options)
                context: BrowserContext = browser.new_context()
                page = context.new_page()
                page.on("pageerror", lambda error: page_errors.append(str(error)))
                page.goto(route, wait_until="domcontentloaded")
                page.wait_for_selector("#enterPhoneLocal")

                registration = page.evaluate(
                    """
                    async () => {
                      const scope = new URL('../', location.href).pathname;
                      const registration = await navigator.serviceWorker.register(
                        new URL('../vivo-sw.js', location.href), {scope}
                      );
                      await navigator.serviceWorker.ready;
                      return {scope, active: Boolean(registration.active)};
                    }
                    """
                )
                assert registration == {"scope": SCOPE_PATH, "active": True}, registration
                page.reload(wait_until="domcontentloaded")
                page.wait_for_function("Boolean(navigator.serviceWorker.controller)")
                historical_v13_assets = expected_cached_assets(v13_root)
                initial_cache = cache_snapshot(page, V13_CACHE, CACHE_ASSERT_PATHS)
                assert V13_CACHE in initial_cache["names"], initial_cache
                assert_exact_cached_assets(initial_cache, historical_v13_assets)

                wait_for_local(page, route)

                legacy_v13 = mark_legacy_cache(page, V13_CACHE, "/* retired v13 cache marker */")
                set_deployment(server, v14_root)
                upgraded_v14 = wait_for_upgrade(page, V13_CACHE, V14_CACHE)
                historical_v14_assets = expected_cached_assets(v14_root)
                assert_exact_cached_assets(
                    cache_snapshot(page, V14_CACHE, CACHE_ASSERT_PATHS),
                    historical_v14_assets,
                )
                context.set_offline(True)
                wait_for_local(page, route)
                before = open_and_create_pool(page, require_current_audit=False)
                after_v14 = reopen_pool_offline(page, route, before)
                assert after_v14["worldId"] == before["worldId"], {"before": before, "after": after_v14}
                assert after_v14["availableTumbo"] == before["availableTumbo"], {"before": before, "after": after_v14}
                assert after_v14["pool"] == before["pool"], {"before": before, "after": after_v14}

                context.set_offline(False)
                legacy_v14 = mark_legacy_cache(
                    page,
                    V14_CACHE,
                    "/* retired v14 cache marker */",
                    V16_TO_V17_ASSERT_PATHS,
                )
                set_deployment(server, v16_root)
                upgraded_v16 = wait_for_upgrade(page, V14_CACHE, V16_CACHE, V16_TO_V17_ASSERT_PATHS)
                historical_v16_assets = expected_cached_assets(v16_root, V16_TO_V17_ASSERT_PATHS)
                assert_exact_cached_assets(
                    cache_snapshot(page, V16_CACHE, V16_TO_V17_ASSERT_PATHS),
                    historical_v16_assets,
                )
                context.set_offline(True)
                after_v16 = reopen_pool_offline(page, route, before)
                assert after_v16["worldId"] == before["worldId"], {"before": before, "after": after_v16}
                assert after_v16["availableTumbo"] == before["availableTumbo"], {"before": before, "after": after_v16}
                assert after_v16["pool"] == before["pool"], {"before": before, "after": after_v16}

                context.set_offline(False)
                legacy_v16 = mark_legacy_cache(
                    page,
                    V16_CACHE,
                    "/* retired v16 cache marker */",
                    V16_TO_V17_ASSERT_PATHS,
                )
                set_deployment(server, v17_root)
                upgraded_v17 = wait_for_upgrade(page, V16_CACHE, V17_CACHE, V16_TO_V17_ASSERT_PATHS)
                assert_exact_cached_assets(
                    upgraded_v17,
                    expected_cached_assets(v17_root, V16_TO_V17_ASSERT_PATHS),
                )
                context.set_offline(True)
                after_v17 = reopen_pool_offline(page, route, before)
                assert after_v17["worldId"] == before["worldId"], {"before": before, "after": after_v17}
                assert after_v17["eyeId"] == before["eyeId"], {"before": before, "after": after_v17}
                assert after_v17["availableTumbo"] == before["availableTumbo"], {"before": before, "after": after_v17}
                assert after_v17["pool"] == before["pool"], {"before": before, "after": after_v17}

                context.set_offline(False)
                legacy_v17 = mark_legacy_cache(
                    page,
                    V17_CACHE,
                    "/* retired v17 cache marker */",
                    V17_TO_V18_ASSERT_PATHS,
                )
                set_deployment(server, v18_root)
                upgraded_v18 = wait_for_upgrade(page, V17_CACHE, V18_CACHE, V17_TO_V18_ASSERT_PATHS)
                assert_exact_cached_assets(
                    upgraded_v18,
                    expected_cached_assets(v18_root, V17_TO_V18_ASSERT_PATHS),
                )
                context.set_offline(True)
                after_v18 = reopen_pool_offline(page, route, before)
                assert after_v18["worldId"] == before["worldId"], {"before": before, "after": after_v18}
                assert after_v18["eyeId"] == before["eyeId"], {"before": before, "after": after_v18}
                assert after_v18["availableTumbo"] == before["availableTumbo"], {"before": before, "after": after_v18}
                assert after_v18["pool"] == before["pool"], {"before": before, "after": after_v18}

                context.set_offline(False)
                legacy_v18 = mark_legacy_cache(
                    page,
                    V18_CACHE,
                    "/* retired v18 cache marker */",
                    V18_TO_V23_ASSERT_PATHS,
                )
                set_deployment(server, v23_root)
                upgraded_v23 = wait_for_upgrade(page, V18_CACHE, V23_CACHE, V18_TO_V23_ASSERT_PATHS)
                assert_exact_cached_assets(
                    upgraded_v23,
                    expected_cached_assets(v23_root, V18_TO_V23_ASSERT_PATHS),
                )
                config_text = upgraded_v23["assets"][TOKEN_CONFIG_PATH]
                policy_text = upgraded_v23["assets"][TOKEN_POLICY_PATH]
                assert "40_000_000_000_000n" in config_text, config_text
                assert "42_000_000_000_000n" not in config_text, config_text
                assert "40 quadrillion-fluff maximum" in policy_text, policy_text
                assert "42 quadrillion-fluff maximum" not in policy_text, policy_text
                context.set_offline(True)
                after_v23 = reopen_pool_offline(page, route, before)
                assert after_v23["worldId"] == before["worldId"], {"before": before, "after": after_v23}
                assert after_v23["eyeId"] == before["eyeId"], {"before": before, "after": after_v23}
                assert after_v23["availableTumbo"] == before["availableTumbo"], {"before": before, "after": after_v23}
                assert after_v23["pool"] == before["pool"], {"before": before, "after": after_v23}

                context.set_offline(False)
                legacy_v23 = mark_legacy_cache(page, V23_CACHE, "/* retired v23 cache marker */", V23_TO_V24_ASSERT_PATHS)
                set_deployment(server, v24_root)
                upgraded_v24 = wait_for_upgrade(page, V23_CACHE, V24_CACHE, V23_TO_V24_ASSERT_PATHS)
                assert_exact_cached_assets(upgraded_v24, expected_cached_assets(v24_root, V23_TO_V24_ASSERT_PATHS))
                assert upgraded_v24["assets"]["phone/material-input-runtime.mjs"] != (v23_root / "phone/material-input-runtime.mjs").read_text(encoding="utf-8")
                assert "record.endPromise" in upgraded_v24["assets"]["phone/material-input-runtime.mjs"]
                context.set_offline(True)
                after_v24 = reopen_pool_offline(page, route, before)
                assert after_v24["worldId"] == before["worldId"]
                assert after_v24["eyeId"] == before["eyeId"]
                assert after_v24["availableTumbo"] == before["availableTumbo"]
                assert after_v24["pool"] == before["pool"]

                context.set_offline(False)
                legacy_v24 = mark_legacy_cache(page, V24_CACHE, "/* retired v24 cache marker */", V23_TO_V24_ASSERT_PATHS)
                set_deployment(server, v25_root)
                upgraded_v25 = wait_for_upgrade(page, V24_CACHE, V25_CACHE, V24_TO_V25_ASSERT_PATHS)
                assert_exact_cached_assets(upgraded_v25, expected_cached_assets(v25_root, V24_TO_V25_ASSERT_PATHS))
                context.set_offline(True)
                after_v25 = reopen_pool_offline(page, route, before)
                for key in ("worldId", "eyeId", "availableTumbo", "pool"):
                    assert after_v25[key] == before[key], key
                context.set_offline(False)
                legacy_v25 = mark_legacy_cache(
                    page, V25_CACHE, "/* retired v25 cache marker */", V25_TO_V45_ASSERT_PATHS,
                )
                set_deployment(server, v45_root)
                upgraded_v45 = wait_for_upgrade(page, V25_CACHE, V45_CACHE, V25_TO_V45_ASSERT_PATHS)
                assert_exact_cached_assets(upgraded_v45, expected_cached_assets(v45_root, V25_TO_V45_ASSERT_PATHS))
                assert "vivoIntelligenceMount" in upgraded_v45["assets"]["phone/index.html"]
                context.set_offline(True)
                after_v45 = reopen_pool_offline(page, route, before)
                assert after_v45["worldId"] == before["worldId"], {"before": before, "after": after_v45}
                assert after_v45["branchId"] == before["branchId"], {"before": before, "after": after_v45}
                assert after_v45["eyeId"] == before["eyeId"], {"before": before, "after": after_v45}
                context.set_offline(False)
                legacy_v45 = mark_legacy_cache(page, V45_CACHE, "/* retired v45 cache marker */", V45_TO_V46_ASSERT_PATHS)
                set_deployment(server, v46_root)
                upgraded_v46 = wait_for_upgrade(page, V45_CACHE, V46_CACHE, V45_TO_V46_ASSERT_PATHS)
                assert_exact_cached_assets(upgraded_v46, expected_cached_assets(v46_root, V45_TO_V46_ASSERT_PATHS))
                assert "claimEconomicCustody" in upgraded_v46["assets"]["phone/vendor/economy/src/domains/token.js"]
                assert upgraded_v46["assets"][STORE_PATH] != (v45_root / STORE_PATH).read_text(encoding="utf-8")
                context.set_offline(True)
                after_v46 = reopen_pool_offline(page, route, before)
                for key in ("worldId", "branchId", "eyeId", "availableTumbo", "pool"):
                    assert after_v46[key] == before[key], key
                page.wait_for_selector("#vivoAIButton", state="attached")
                memory = page.evaluate("""async () => {
                  const {exampleMemory} = await import('./constructive-memory.mjs');
                  const e = await window.VivaPhoneEngine.snapshot();
                  const scope = {worldId:e.snapshot.worldId, projectId:e.branchId};
                  return exampleMemory(scope).query({scope, start:17, path:[0,1,2,3]});
                }""")
                assert memory["status"] == "matched" and memory["value"] == 7, memory
                assert memory["authorizesAction"] is False, memory

                # Verify the actual v46 assets before poisoning that cache.
                # The new helper was absent from v46; do not invent it there.
                previous_projection = cache_snapshot(page, V46_CACHE, V46_TO_V47_EXISTING_PATHS)
                assert_exact_cached_assets(previous_projection, expected_cached_assets(v46_root, V46_TO_V47_EXISTING_PATHS))
                assert cache_snapshot(page, V46_CACHE, [PROJECTION_ROUTE_PATH])["assets"][PROJECTION_ROUTE_PATH] is None
                context.set_offline(False)
                legacy_v46 = mark_legacy_cache(page, V46_CACHE, "/* retired v46 cache marker */", V46_TO_V47_EXISTING_PATHS)
                set_deployment(server, v47_root)
                upgraded_v47 = wait_for_upgrade(page, V46_CACHE, V47_CACHE, V46_TO_V47_ASSERT_PATHS)
                assert_exact_cached_assets(upgraded_v47, expected_cached_assets(v47_root, V46_TO_V47_ASSERT_PATHS))
                account_path = "phone/ai-accounts-panel.mjs"
                assert upgraded_v47["assets"][account_path] != (v46_root / account_path).read_text(encoding="utf-8")
                assert "vivo-account-advanced" in upgraded_v47["assets"][account_path]
                assert "./canonical-projection-route.mjs" in upgraded_v47["assets"]["phone/bootstrap.mjs"]
                for asset in ("phone/bootstrap.mjs", "phone/projection.mjs"):
                    assert upgraded_v47["assets"][asset] != previous_projection["assets"][asset], asset
                context.set_offline(True)
                after_v47 = reopen_pool_offline(page, route, before)
                for key in ("worldId", "branchId", "eyeId", "availableTumbo", "pool"):
                    assert after_v47[key] == before[key], key
                assert set(before["receiptIds"]).issubset(after_v47["receiptIds"])
                page.wait_for_selector("#vivoAIButton", state="attached")
                memory = page.evaluate("""async () => {
                  const {exampleMemory} = await import('./constructive-memory.mjs');
                  const e = await window.VivaPhoneEngine.snapshot();
                  const scope = {worldId:e.snapshot.worldId, projectId:e.branchId};
                  return exampleMemory(scope).query({scope, start:17, path:[0,1,2,3]});
                }""")
                assert memory["status"] == "matched" and memory["value"] == 7, memory
                assert memory["authorizesAction"] is False, memory
                projection_handoff = page.evaluate("""async () => {
                  const {canonicalProjectionControllerUrl} = await import('./canonical-projection-route.mjs');
                  return canonicalProjectionControllerUrl({pageUrl: location.href});
                }""")
                expected_handoff = f"http://127.0.0.1:{server.server_port}/index.html?feature=reality-lens&projection-controller=1"
                assert projection_handoff == expected_handoff, projection_handoff

                context.set_offline(False)
                changed = [PANEL_PATH, MANIFEST_PATH, "phone/index.html", "phone/phone-world.css", "phone/bootstrap.mjs"]
                mark_legacy_cache(page, V47_CACHE, "/* retired v47 cache marker */", changed)
                set_deployment(server, web_root)
                upgraded_v48 = wait_for_upgrade(page, V47_CACHE, V48_CACHE, V46_TO_V47_ASSERT_PATHS)
                assert_exact_cached_assets(upgraded_v48, expected_cached_assets(web_root, V46_TO_V47_ASSERT_PATHS))
                for asset in changed:
                    assert upgraded_v48["assets"][asset] != upgraded_v47["assets"][asset], asset
                context.set_offline(True)
                after_v48 = reopen_pool_offline(page, route, before)
                for key in ("worldId", "branchId", "eyeId", "availableTumbo", "pool"):
                    assert after_v48[key] == before[key], key
                assert set(before["receiptIds"]).issubset(after_v48["receiptIds"])
                page.locator('[data-action="tab:prediction"]').click()
                page.get_by_role("button", name="Open prediction board").wait_for()
                assert not page_errors, page_errors
                result = {
                    "v13ToV14": {
                        "historicalCommit": HISTORICAL_V13_COMMIT,
                        "oldCacheRetired": V13_CACHE not in upgraded_v14["names"],
                        "newCachePresent": V14_CACHE in upgraded_v14["names"],
                        "exactHistoricalAssets": True,
                        "legacyAssetsObserved": all("retired v13 cache marker" in value for value in legacy_v13["assets"].values()),
                        "newPanelCached": "house-pool:create" in upgraded_v14["assets"][PANEL_PATH],
                        "newModelCached": "createHousePool" in upgraded_v14["assets"][MODEL_PATH],
                        "housePoolReopenedOffline": after_v14["pool"] == before["pool"],
                        "cacheNames": upgraded_v14["names"],
                    },
                    "v14ToV16": {
                        "historicalCommit": HISTORICAL_V16_COMMIT,
                        "oldCacheRetired": V14_CACHE not in upgraded_v16["names"],
                        "newCachePresent": V16_CACHE in upgraded_v16["names"],
                        "exactHistoricalAssets": True,
                        "legacyAssetsObserved": all("retired v14 cache marker" in value for value in legacy_v14["assets"].values()),
                        "newPanelCached": "house-pool:create" in upgraded_v16["assets"][PANEL_PATH],
                        "newModelCached": "createHousePool" in upgraded_v16["assets"][MODEL_PATH],
                        "housePoolReopenedOffline": after_v16["pool"] == before["pool"],
                        "worldIdentityPreserved": after_v16["worldId"] == before["worldId"],
                        "cacheNames": upgraded_v16["names"],
                    },
                    "v16ToV17": {
                        "historicalCommit": HISTORICAL_V16_COMMIT,
                        "oldCacheRetired": V16_CACHE not in upgraded_v17["names"],
                        "newCachePresent": V17_CACHE in upgraded_v17["names"],
                        "exactHistoricalAssets": True,
                        "exactChangedShellAssets": True,
                        "legacyAssetsObserved": all("retired v16 cache marker" in value for value in legacy_v16["assets"].values()),
                        "newPanelCached": "house-pool:create" in upgraded_v17["assets"][PANEL_PATH],
                        "newModelCached": "createHousePool" in upgraded_v17["assets"][MODEL_PATH],
                        "housePoolReopenedOffline": after_v17["pool"] == before["pool"],
                        "worldIdentityPreserved": after_v17["worldId"] == before["worldId"],
                        "eyeIdentityPreserved": after_v17["eyeId"] == before["eyeId"],
                        "cacheNames": upgraded_v17["names"],
                    },
                    "v17ToV18": {
                        "historicalCommit": HISTORICAL_V17_COMMIT,
                        "oldCacheRetired": V17_CACHE not in upgraded_v18["names"],
                        "newCachePresent": V18_CACHE in upgraded_v18["names"],
                        "exactHistoricalAssets": True,
                        "exactChangedShellAssets": True,
                        "legacyAssetsObserved": all("retired v17 cache marker" in value for value in legacy_v17["assets"].values()),
                        "newPanelCached": "house-pool:create" in upgraded_v18["assets"][PANEL_PATH],
                        "newModelCached": "createHousePool" in upgraded_v18["assets"][MODEL_PATH],
                        "housePoolReopenedOffline": after_v18["pool"] == before["pool"],
                        "worldIdentityPreserved": after_v18["worldId"] == before["worldId"],
                        "eyeIdentityPreserved": after_v18["eyeId"] == before["eyeId"],
                        "cacheNames": upgraded_v18["names"],
                    },
                    "v18ToV23": {
                        "historicalCommit": HISTORICAL_V18_COMMIT,
                        "oldCacheRetired": V18_CACHE not in upgraded_v23["names"],
                        "newCachePresent": V23_CACHE in upgraded_v23["names"],
                        "exactHistoricalAssets": True,
                        "exactChangedShellAssets": True,
                        "legacyAssetsObserved": all("retired v18 cache marker" in value for value in legacy_v18["assets"].values()),
                        "projectionHelperCached": "export function projectPhonePoint" in upgraded_v23["assets"]["phone/projection-parameters.mjs"],
                        "40TConfigCached": "40_000_000_000_000n" in upgraded_v23["assets"][TOKEN_CONFIG_PATH],
                        "40TPolicyCached": "40 quadrillion-fluff maximum" in upgraded_v23["assets"][TOKEN_POLICY_PATH],
                        "newPanelCached": "house-pool:create" in upgraded_v23["assets"][PANEL_PATH],
                        "newModelCached": "createHousePool" in upgraded_v23["assets"][MODEL_PATH],
                        "housePoolReopenedOffline": after_v23["pool"] == before["pool"],
                        "worldIdentityPreserved": after_v23["worldId"] == before["worldId"],
                        "eyeIdentityPreserved": after_v23["eyeId"] == before["eyeId"],
                        "cacheNames": upgraded_v23["names"],
                    },
                    "v23ToV24": {
                        "historicalCommit": HISTORICAL_V23_COMMIT,
                        "oldCacheRetired": V23_CACHE not in upgraded_v24["names"],
                        "newCachePresent": V24_CACHE in upgraded_v24["names"],
                        "exactChangedShellAssets": True,
                        "legacyAssetsObserved": all("retired v23 cache marker" in value for value in legacy_v23["assets"].values()),
                        "materialContactLifecycleCached": "record.endPromise" in upgraded_v24["assets"]["phone/material-input-runtime.mjs"],
                        "housePoolReopenedOffline": after_v24["pool"] == before["pool"],
                        "worldIdentityPreserved": after_v24["worldId"] == before["worldId"],
                        "eyeIdentityPreserved": after_v24["eyeId"] == before["eyeId"],
                        "cacheNames": upgraded_v24["names"],
                    },
                    "v24ToV25": {
                        "historicalCommit": HISTORICAL_V24_COMMIT,
                        "oldCacheRetired": V24_CACHE not in upgraded_v25["names"],
                        "newCachePresent": V25_CACHE in upgraded_v25["names"],
                        "exactStationAssets": True,
                        "legacyAssetsObserved": all("retired v24 cache marker" in value for value in legacy_v24["assets"].values()),
                        "housePoolReopenedOffline": after_v25["pool"] == before["pool"],
                        "worldIdentityPreserved": after_v25["worldId"] == before["worldId"],
                        "eyeIdentityPreserved": after_v25["eyeId"] == before["eyeId"],
                        "cacheNames": upgraded_v25["names"],
                    },
                    "v25ToV45": {
                        "historicalCommit": HISTORICAL_V25_COMMIT,
                        "oldCacheRetired": V25_CACHE not in upgraded_v45["names"],
                        "newCachePresent": V45_CACHE in upgraded_v45["names"],
                        "exactChangedAssets": True,
                        "legacyAssetsObserved": all("retired v25 cache marker" in value for value in legacy_v25["assets"].values()),
                        "nativeIntelligenceMountPresent": True,
                        "constructedMemoryRunsOffline": memory["value"] == 7,
                        "housePoolReopenedOffline": after_v45["pool"] == before["pool"],
                        "worldIdentityPreserved": after_v45["worldId"] == before["worldId"],
                        "branchIdentityPreserved": after_v45["branchId"] == before["branchId"],
                        "eyeIdentityPreserved": after_v45["eyeId"] == before["eyeId"],
                        "cacheNames": upgraded_v45["names"],
                    },
                    "v45ToV46": {
                        "historicalCommit": HISTORICAL_V45_COMMIT,
                        "oldCacheRetired": V45_CACHE not in upgraded_v46["names"],
                        "newCachePresent": V46_CACHE in upgraded_v46["names"],
                        "exactCanonicalEconomyAssets": True,
                        "legacyAssetsObserved": all("retired v45 cache marker" in value for value in legacy_v45["assets"].values()),
                        "housePoolReopenedOffline": after_v46["pool"] == before["pool"],
                        "persistedBalancePreserved": after_v46["availableTumbo"] == before["availableTumbo"],
                        "persistedReceiptsPreserved": set(before["receiptIds"]).issubset(after_v46["receiptIds"]),
                        "worldBranchEyePreserved": all(after_v46[key] == before[key] for key in ("worldId", "branchId", "eyeId")),
                        "cacheNames": upgraded_v46["names"],
                    },
                    "v46ToV47": {
                        "historicalCommit": HISTORICAL_V46_COMMIT,
                        "oldCacheRetired": V46_CACHE not in upgraded_v47["names"],
                        "newCachePresent": V47_CACHE in upgraded_v47["names"],
                        "exactProjectionAndShellAssets": True,
                        "exactAccountPanelCached": True,
                        "constructiveMemoryReopenedOffline": True,
                        "legacyAssetsObserved": all("retired v46 cache marker" in value for value in legacy_v46["assets"].values()),
                        "projectionHandoffResolvedOffline": projection_handoff == expected_handoff,
                        "housePoolReopenedOffline": after_v47["pool"] == before["pool"],
                        "persistedBalancePreserved": after_v47["availableTumbo"] == before["availableTumbo"],
                        "persistedReceiptsPreserved": set(before["receiptIds"]).issubset(after_v47["receiptIds"]),
                        "worldBranchEyePreserved": all(after_v47[key] == before[key] for key in ("worldId", "branchId", "eyeId")),
                        "cacheNames": upgraded_v47["names"],
                    },
                    "v47ToV48": {
                        "historicalCommit": HISTORICAL_V47_COMMIT,
                        "oldCacheRetired": V47_CACHE not in upgraded_v48["names"],
                        "newCachePresent": V48_CACHE in upgraded_v48["names"],
                        "predictionControlsReopenedOffline": True,
                        "housePoolReopenedOffline": after_v48["pool"] == before["pool"],
                    },
                    "persistedBalancePreservedAcrossV45": after_v45["availableTumbo"] == before["availableTumbo"],
                    "persistedReceiptPreservedAcrossV45": set(before["receiptIds"]).issubset(after_v45["receiptIds"]),
                    "persistedBalancePreservedAcrossV16": after_v16["availableTumbo"] == before["availableTumbo"],
                    "persistedReceiptPreservedAcrossV16": set(before["receiptIds"]).issubset(after_v16["receiptIds"]),
                    "persistedBalancePreserved": after_v17["availableTumbo"] == before["availableTumbo"],
                    "persistedReceiptPreserved": set(before["receiptIds"]).issubset(after_v17["receiptIds"]),
                    "persistedBalancePreservedAcrossV18": after_v18["availableTumbo"] == before["availableTumbo"],
                    "persistedReceiptPreservedAcrossV18": set(before["receiptIds"]).issubset(after_v18["receiptIds"]),
                    "persistedBalancePreservedAcrossV23": after_v23["availableTumbo"] == before["availableTumbo"],
                    "persistedReceiptPreservedAcrossV23": set(before["receiptIds"]).issubset(after_v23["receiptIds"]),
                    "persistedBalancePreservedAcrossV24": after_v24["availableTumbo"] == before["availableTumbo"],
                    "persistedReceiptPreservedAcrossV24": set(before["receiptIds"]).issubset(after_v24["receiptIds"]),
                    "housePoolReopenedOffline": True,
                    "cacheNames": upgraded_v48["names"],
                    "pool": after_v48["pool"],
                    "pageErrors": page_errors,
                }
                print(json.dumps(result, indent=2))
                context.close()
                browser.close()
                return result
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)


if __name__ == "__main__":
    run()
