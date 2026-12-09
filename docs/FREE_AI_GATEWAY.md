# maTumbo Free AI Gateway — invitation-gated pilot

## Baseline and status

Continues PR #235 and does not replace PR #245's fifteen NVIDIA specialist
contracts. The five text-only candidate transports are NVIDIA, Groq, Gemini,
OpenRouter, and Cloudflare Workers AI. None is enabled by default. These
are candidate wire implementations, not verified live entitlement or billing.

This pilot attaches to the existing authenticated canonical remote Vivo server.
It uses its `authenticate()` result and stable actor identifier. It does not
create a second identity system, change the world, or provide public sign-up.
The current remote server is a two-person/invitation environment. Foundry's
separate hosted account and Worker/D1 boundary has not been migrated.

## Install approved accounts on the backend

Use the deployment host's secret manager or environment injection, not a browser
form, chat transcript, Git repository, or public configuration file. Reuse the
operator's legitimate accounts. Do not create accounts, rotate keys, or switch
models to defeat a provider quota. One configured account slot per provider is
intentional in this pilot. Other legitimate quota domains can be reviewed later.

1. Confirm provider terms permit the intended third-party/user-facing usage.
   Confirm the actual account and model have a hard non-billable limit, and
   billing cannot automatically continue past the allowance. A provider that
   only offers development trials must remain unavailable to ordinary users.
2. Provision a dedicated scoped credential in your backend secret manager.
   Avoid reusing an owner's private agent or specialist credentials.
3. Set `VIVO_FREE_AI_<PROVIDER>_KEY` for each approved provider, with provider
   `NVIDIA`, `GROQ`, `GOOGLE`, `OPENROUTER`, or `CLOUDFLARE`. Cloudflare also
   needs `VIVO_FREE_AI_CLOUDFLARE_ACCOUNT_ID` (32 hex characters). Keep the
   Cloudflare account on a genuinely non-billable plan for this use.
4. Populate `VIVO_FREE_AI_ACCOUNTS` with a JSON array of approved account
   descriptors. Example shape below is a *disabled illustration*, not an
   entitlement assertion. Use the Unix time when your approval expires (at most
   30 days in the future). Only set either confirmation true after actually
   checking the terms and billing configuration. NVIDIA shared access requires
   the additional `nvidiaProductionEntitlementConfirmed: true`; the developer
   prototype key by itself is not a production entitlement.

```json
[
  {
    "provider": "groq",
    "model": "openai/gpt-oss-20b",
    "dailyRequests": 20,
    "minuteRequests": 4,
    "freeOnlyConfirmed": false,
    "sharedUseApproved": false,
    "reviewUntil": 0
  }
]
```

The illustration fails closed by design. The code contains a narrow reviewed
model list. Model availability and free pricing are dynamic; do not substitute
an arbitrary model identifier, endpoint, or user-supplied key. OpenRouter is
restricted to an explicit free text model, a zero prompt/completion price
ceiling, and no provider fallback. Google free-tier prompts may be used to
improve its products; review the privacy terms. Provider-specific account limits
and token/compute caps are additional to the gateway request count.

## Quotas and security

Default per-actor limit: 5 attempts per UTC day, 2 attempts per rolling minute.
Default shared limit: 50 attempts/day. `VIVO_FREE_AI_USER_DAILY` (1–20) and
`VIVO_FREE_AI_GLOBAL_DAILY` (1–200) configure pilot ceilings. Each configured
provider also has a daily and minute ceiling. OpenRouter's pilot daily ceiling
cannot exceed 50. Other provider daily ceilings cannot exceed 100. No automatic
retry, cross-provider fallback, paid fallback or background inference.

SQLite file `free-ai-usage.sqlite` lives in the same protected backend data
directory as other Vivo private state. Attempts are reserved atomically before
network sends, including unsuccessful or cancelled sends. Nonces are hashed and
remembered for approximately 30 days; a repeat cannot move to another provider.
No prompt, answer, API key or bearer token is saved in this ledger. Rate-limit
pauses persist across restart. A 401/402/403 from an upstream pauses the account
until manual operator review; do not clear a pause until the real cause is
resolved. With the service stopped and the protected DB backed up, an operator
may remove that provider's row from `pauses` after review. Do not reset the
attempt ledger to increase allowances. Single-process in-flight concurrency is
bounded at two total and one per provider; do not treat it as a multi-replica
lease. The pilot is not a distributed production quota service.

## Authenticated routes

- `GET /api/ai/free/status`: own allowance, safe provider metadata, state.
- `GET /api/ai/free/admin/status`: existing owner role only, shared usage counts,
  provider limits, review expiry and pause state; no secrets.
- `POST /api/ai/free/respond`: same-origin bearer authorization, explicit
  external send, exact JSON keys `provider`, `requestId`, `prompt`, `externalSend`.

Example fixture request (no real service or credential):

```json
{"provider":"groq","requestId":"fixture_request_00000001","prompt":"Explain a public science fact.","externalSend":true}
```

Only the explicit user message is sent. Do not pass private objects, TriBrain
memory, world context, tools, conversation histories, credentials, or arbitrary
provider URLs. Obvious secret-like input is rejected, but this is not a complete
PII detector. The UI must disclose external processing, restrict the free lane
 to non-sensitive text and never silently attach private content. The result is
advisory only. Authorization is checked before and after body reading and again
before returning the result. Revocation during an already transmitted inference
cannot undo the external send, but the result is withheld.

## Verify

```sh
PYTHONPATH="$PWD" python -m unittest discover -s services/vivo/tests/remote -p 'test_free_ai_gateway.py' -v
```

Focused tests run with synthetic credentials, injected providers and actual
loopback HTTP route requests. Upstream protocol tests mock the HTTP transport
and verify bounded responses, fixed destinations, no redirect/proxy and safe
errors. No live provider usage, billing or public end-user entitlement was
verified. Full existing remote regression and hosted deployment are separate.

## Provider documentation reviewed 2026-12-06

- NVIDIA NIM FAQ: https://docs.api.nvidia.com/nim/docs/product
- NVIDIA hosted LLM API: https://docs.api.nvidia.com/nim/reference/llm-apis
- Groq API/limits: https://console.groq.com/docs/api-reference and https://console.groq.com/docs/rate-limits
- Gemini pricing and API: https://ai.google.dev/gemini-api/docs/pricing and https://ai.google.dev/gemini-api/docs/openai
- OpenRouter free models and support: https://openrouter.ai/collections/free-models and https://openrouter.ai/support/
- Cloudflare pricing and API: https://developers.cloudflare.com/workers-ai/platform/pricing/ and https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/

## Next integration boundary

Verify the existing repository CI; connect a small owner-only Provider Vault
object and user allowance display within existing object UI; add licensed local
open-weight runtime support separately; reconcile the authenticated Foundry
account identity and distributed Worker/D1 ledger before public access. Do not
expose public inference routes until provider terms, real hard no-charge caps,
identity/revocation, abuse controls and privacy policy are verified.
