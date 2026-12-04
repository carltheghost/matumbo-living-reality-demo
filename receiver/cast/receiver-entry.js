import { createCastReceiver } from "../../src/cast/cast-receiver.js";

const status = document.getElementById("receiver-status");
const setStatus = (state, detail = null) => {
  if (!status) return;
  status.dataset.state = state;
  status.textContent = detail ?? ({
    starting: "Starting secure Cast receiver…",
    "ready-for-pairing": "Receiver ready · waiting for an explicitly selected sender",
    handshaking: "Authenticating this receiver…",
    authenticated: "Transport authenticated · Lens Stage renderer not mounted",
    disconnected: "Disconnected · waiting for a new authenticated session",
  }[state] ?? state);
};

async function boot() {
  try {
    if (!globalThis.cast?.framework?.CastReceiverContext) {
      throw new Error("GOOGLE_CAST_RECEIVER_FRAMEWORK_UNAVAILABLE");
    }
    // Elisa's parallel M1 branch owns this contract. Dynamic import keeps the
    // receiver shell parseable while that file is still being integrated.
    const contractModule = await import("../../src/contracts/session-contract.js");
    const context = globalThis.cast.framework.CastReceiverContext.getInstance();
    const rendererAdapter = globalThis.__MATUMBO_LENS_STAGE_ADAPTER__ ?? null;
    const receiver = createCastReceiver({
      context,
      createSessionContract: contractModule.createSessionContract,
      rendererAdapter,
      onState: (snapshot) => {
        const ready = snapshot.state === "authenticated" && Boolean(rendererAdapter);
        setStatus(snapshot.state, ready
          ? "Authenticated · Lens Stage adapter mounted"
          : snapshot.state === "authenticated"
            ? "Transport authenticated · Lens Stage renderer not mounted (M3)"
            : null);
      },
      onError: (error) => setStatus("error", String(error?.message ?? "Receiver error")),
    });
    receiver.start();
    globalThis.__MATUMBO_CAST_RECEIVER__ = receiver;
    globalThis.addEventListener("pagehide", () => { void receiver.destroy(); }, { once: true });
  } catch (error) {
    setStatus("error", String(error?.message ?? "Receiver startup failed"));
  }
}

void boot();
