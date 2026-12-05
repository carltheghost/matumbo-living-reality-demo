# Connections and tools

Open **Web + AI → AI HELP → Connections**. These controls are inside the existing Web + AI object. They reuse the current feature navigator and original Bot Plaza, sources and My GPT owners. Opening the panel makes no public request and sends no prompt.

**Refresh assistant status** reads bounded local bridge status. **Check connections** reads four fixed public endpoints (Open-Meteo's New York example, Frankfurter's ECB rates, USGS earthquakes and DeFiLlama Aave TVL), plus local bridge status. The rates check has one fixed alternate, ExchangeRate-API, and retains the first failure and actual chosen source. A per-source Check requests that source alone. There is no recurring polling. Unknown or newly added navigation methods cannot trigger provider refresh; only explicit refresh intents can do so.

The reference calculator uses the fetched EUR/USD/GBP observation locally. It validates dates, a seven-day maximum age, positive finite rates and matching provider/source provenance. Missing, stale or malformed observations stay unavailable. It does not execute a trade or payment; estimates exclude fees and spreads.

**Open My GPT** and **Open API setup** select the corresponding mode in the same MY GPT tab. The Network snapshot includes readiness and safe storage metadata, without account names, account IDs, model catalogs or conversation text. [My GPT setup](MY_GPT.md) describes its optional same-origin loopback bridge.

The Lens Guide and Plan Helper entries read the actual Bot Plaza registry. They do not manufacture installation or enabled status. Opening a helper selects its original Bot Plaza owner. These bounded bundled helpers produce local route guidance/checklists; they have no provider or execution capabilities.

## Optional NVIDIA advice

The optional bridge accepts `NVIDIA_API_KEY` and `NVIDIA_MODEL` only in its server environment. Start `python scripts/provider_bridge.py --port 8082`; the default model is a configurable prototype choice, not a guarantee of entitlement or availability. The app shows a configured key as **untested**. **Send to NVIDIA** is the only action that submits the entered bounded prompt. A completed response establishes verified status; errors remain visible. No browser key field, arbitrary upstream URL, selected remote tool or external economic action is accepted.

The bridge binds to `127.0.0.1`, validates Host/Origin, allows only specific routes, limits requests and accepts bounded JSON bodies. GPT account access additionally requires the exact local app origin and its custom request header for mutations. Public status/source reads and the NVIDIA prototype keep their explicit documented origin handling; GPT credentials cannot be accessed from the hosted page.

**Stop waiting**, closing the owner, or destroying it aborts local waits and discards stale UI updates. A remote provider may still complete an already submitted request. Public responses and assistant text are observations/advice, not authority over the canonical ledger or world.

## Verification

`node --test tests/api-connections.test.mjs tests/network-tools.test.mjs tests/my-gpt-ui.test.mjs tests/provider-navigation.test.mjs` exercises the live controls with provider fixtures. `python -m unittest discover -s tests -p 'test_*bridge.py' -v` runs real loopback HTTP and cryptographic identity checks using fixture keys and transports. No test invokes a live provider.

`node tests/browser-conversation-owners.mjs` (also `node scripts/verify-network-tools.cjs`) checks the current app on desktop and a touch/reduced-motion viewport through `MATUMBO_PREVIEW_URL`. It covers room save/leave/re-enter/reload, keyboard tabs, embedded Connections, same-owner provider selection and preservation of COMPUTE, using the existing renderer. The `Conversation owner proof` workflow runs this proof and uploads evidence. Browser execution is a distinct gate from Node handler tests.
