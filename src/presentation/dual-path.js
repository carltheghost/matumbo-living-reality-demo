/**
 * Unified "Project to TV" action. Cast is attempted first when configured;
 * QR/browser relay is the guaranteed cross-TV fallback.
 */
export function createDualPresentationController({
  castSender = null,
  startQrPresentation,
  onState = null,
  onError = null,
} = {}) {
  if (typeof startQrPresentation !== "function") {
    throw new TypeError("QR/browser relay fallback is required");
  }
  let initialized = false;
  let activePath = null;
  let active = null;
  let busy = false;

  function publish(state, detail = null) {
    try { onState?.(Object.freeze({ state, detail, activePath })); } catch {}
  }

  async function initialize() {
    if (initialized) return true;
    if (!castSender) {
      initialized = true;
      publish("ready", "QR/browser relay is the available path");
      return true;
    }
    try {
      await castSender.initialize();
      initialized = true;
      publish("ready");
      return true;
    } catch (error) {
      initialized = true;
      publish("ready", "Cast unavailable; QR/browser relay will be used");
      try { onError?.(error); } catch {}
      return false;
    }
  }

  async function projectToTv() {
    if (busy) throw new Error("PRESENTATION_START_ALREADY_RUNNING");
    busy = true;
    publish("connecting");
    try {
      if (!initialized) await initialize();
      if (castSender) {
        try {
          await castSender.connect();
          activePath = "cast";
          active = castSender;
          publish("cast-connected");
          return Object.freeze({ path: "cast", controller: active });
        } catch (castError) {
          try { await castSender.disconnect(); } catch {}
          try { onError?.(castError); } catch {}
          publish("cast-fallback", "Cast unavailable or not selected; opening QR pairing");
        }
      }
      try {
        const qr = await startQrPresentation();
        if (!qr?.client || typeof qr.tvUrl !== "string") throw new Error("QR_PRESENTATION_START_INVALID");
        await qr.client.connect();
        activePath = "qr";
        active = qr;
        publish("qr-ready", { tvUrl: qr.tvUrl, expiresAt: qr.expiresAt });
        return Object.freeze({ path: "qr", controller: qr, tvUrl: qr.tvUrl, expiresAt: qr.expiresAt });
      } catch (qrError) {
        publish("manual-fallback", "Automatic pairing unavailable; open the Lens Stage URL in the TV browser");
        try { onError?.(qrError); } catch {}
        throw qrError;
      }
    } finally {
      busy = false;
    }
  }

  async function disconnect() {
    const current = active;
    const path = activePath;
    active = null;
    activePath = null;
    if (path === "cast") await current?.disconnect?.();
    else if (path === "qr") await current?.client?.close?.("owner-disconnected");
    publish("disconnected");
  }

  return Object.freeze({
    initialize, projectToTv, disconnect,
    getSnapshot: () => Object.freeze({ initialized, busy, activePath, connected: Boolean(active) }),
  });
}
