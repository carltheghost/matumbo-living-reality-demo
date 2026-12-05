# My GPT in Web + AI

Open the existing **Web + AI** object and choose **MY GPT**. The original WEB, AI HELP and COMPUTE sections remain available. Assistant profiles, selected conversation history and reviewed drafts belong to this same object; closing it does not create another surface.

## Local workspace

Create a local assistant profile with instructions and reference notes. You can save a supported ChatGPT GPT link, open that link yourself, or import a ChatGPT JSON export. Import follows the selected branch and retains only ordinary user/assistant text; system messages, tool calls, analysis, images and hidden branches are excluded. A custom GPT link does not give the app its configuration or account history. Export local history before removing it; clearing uses a second visible confirmation.

The workspace stores readable text in this browser under `tumbo.my-gpt.workspace.v1`. It has bounded profiles, conversations, messages and imports. A storage conflict preserves the newer saved workspace and leaves the divergent draft exportable. An unavailable store is shown as session-only; private material is not silently treated as saved.

## Optional local provider bridge

The hosted page can use local profiles, imports and exports. Account operations require opening the app through its separate loopback bridge. From a checkout of this repository:

```sh
python -m pip install -r requirements-gpt.txt
python scripts/provider_bridge.py --port 8082
```

Open `http://127.0.0.1:8082/?feature=web-ai`, choose MY GPT, then open **Account & setup**. Merely starting the bridge or opening the object does not send a provider prompt.

**ChatGPT plan:** choose an existing local registration or add an account. The plan-use checkbox starts clear. Checking it adds the plan-use permission to the authorization request; otherwise sign-in requests identity/session scopes only. Press **Continue with ChatGPT** to use the official authorization page, then return to the app. The bridge validates state, PKCE, nonce, signed identity, issuer, audience and returned granted scopes before saving the registration. Loading available models is a separate account read. A message is allowed only with the currently selected authorized account and a model returned for it.

**OpenAI API:** configuration uses `OPENAI_API_KEY` and an optional `OPENAI_MODEL` in the local server environment. This mode has separate API billing. The app never asks for a key in its browser form, stores it in browser storage, or sends it in a URL. A configured credential is shown as untested until an explicitly sent message receives a completed response.

Only the selected assistant instructions, bounded reference notes and selected bounded conversation are sent. The bridge supplies no tools, computer control, trade, wallet or payment authority. Optional provider use remains subject to the account's availability and limits. This integration review used fixtures and local HTTP tests, with no live sign-in or inference.

On Windows the bridge uses current-user DPAPI for stored credentials. On Unix it uses an owner-only directory and file; those Unix records are not encrypted at rest. Failure to establish the store leaves a visibly session-only bridge and preserves the earlier file. Credentials are outside the public site tree and are never served by the static asset allowlist. Disconnect removes selected local credentials and reports whether remote revocation was actually confirmed.

## Voice

**Listen** starts the browser speech service explicitly; that service may transmit audio to its provider. Stop, review the editable words, then **Send**. Read-aloud is optional. **Hands-free turns** requires its own checkbox before **Start voice dialogue** can submit a recognized pause. The selected provider, account, assistant, model and conversation remain the destination. Closing, minimizing, hiding the page, or changing that destination stops voice activity. Recognized text cannot sign in or grant plan permission.

## Connection evidence

Opening a panel, finding a key or completing sign-in does not prove that inference works. The UI distinguishes unavailable, configured, authorized and verified replies. Timeouts release controls, retain the prompt locally and ignore late answers. Stopping local waiting does not claim that remote processing was cancelled.

Protocol references: [OpenAI ChatGPT plan usage overview](https://developers.openai.com/siwc/token-sharing-open-source) and [registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in). The provider contracts were reviewed on 2026-12-04; only a successful request from an authorized configured installation establishes live service availability.
