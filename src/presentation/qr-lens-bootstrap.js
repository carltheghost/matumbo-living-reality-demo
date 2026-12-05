/**
 * Loaded by the canonical maTumbo app entry only on /lens/receive.
 * It reuses the existing page renderer via __MATUMBO_LENS_STAGE_ADAPTER__;
 * it does not create a second Three.js scene.
 */
import { createTvPresentationRelayClient } from "./relay-client.js";
import { createQrRelayReceiver } from "./relay-session.js";

export async function bootQrLensReceiver({
  windowRoot = globalThis.window,
  config = globalThis.__MATUMBO_PRESENTATION_CONFIG__,
  rendererAdapter = globalThis.__MATUMBO_LENS_STAGE_ADAPTER__,
  createSessionContract,
  viewContextApi,
  objectIndexProvider,
  onState,
  onError,
} = {}) {
  if (windowRoot?.location?.pathname !== "/lens/receive") return null;
  if (!config?.relayUrl || typeof createSessionContract !== "function") {
    throw new Error("QR_LENS_RECEIVER_CONFIGURATION_MISSING");
  }
  if (!rendererAdapter) throw new Error("CANONICAL_LENS_STAGE_ADAPTER_NOT_MOUNTED");
  const transport = await createTvPresentationRelayClient({
    relayUrl: config.relayUrl,
    locationRoot: windowRoot.location,
    onState,
    onError,
  });
  const pairing = new URLSearchParams(windowRoot.location.hash.slice(1));
  const receiver = createQrRelayReceiver({
    transport,
    createSessionContract,
    room: pairing.get("room"),
    rendererAdapter,
    viewContextApi,
    objectIndexProvider,
    onState,
    onError,
  });
  await receiver.connect();
  // Remove credentials from the visible address bar immediately after parsing.
  windowRoot.history?.replaceState?.(null, "", windowRoot.location.pathname + windowRoot.location.search);
  windowRoot.__MATUMBO_QR_LENS_RECEIVER__ = receiver;
  windowRoot.addEventListener("pagehide", () => { void receiver.close("tv-page-closed"); }, { once: true });
  return receiver;
}
