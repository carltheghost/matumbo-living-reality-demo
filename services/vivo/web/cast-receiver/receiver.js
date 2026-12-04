import { createCastReceiver } from "../../../../src/render/cast-transport.js";

const status = document.getElementById("status");
const root = document.getElementById("world");
let latest = null;

function renderReadOnlyView(view) {
  latest = view;
  document.body.dataset.state = "connected";
  status.textContent = `Connected · ${view.cameraMode} · revision ${view.viewRevision}`;
  // M3 replaces this safe receiver shell with the canonical Lens Stage renderer.
  // M2B deliberately does not construct a second or simulated canonical world.
  root.replaceChildren();
  const panel = document.createElement("div");
  panel.style.cssText = "position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:4vw";
  const content = document.createElement("div");
  const heading = document.createElement("h2");
  heading.textContent = "Canonical world session connected";
  heading.style.fontSize = "clamp(24px,4vw,52px)";
  const detail = document.createElement("p");
  detail.style.color = "#9cb8ae";
  detail.textContent = `World ${view.world.worldId} · version ${view.world.worldVersion} · selected object ${view.selectedObjectId ?? "none"}`;
  content.append(heading, detail);
  panel.append(content);
  root.append(panel);
}

const receiver = createCastReceiver({
  receiverRoot: globalThis.cast,
  onView: renderReadOnlyView,
  onState: (event) => {
    if (event.state === "revoked" || event.state === "receiver-stopped") {
      latest = null;
      document.body.dataset.state = "waiting";
      status.textContent = "Waiting for Cast session";
      root.replaceChildren();
    }
  },
  onError: (error) => {
    status.textContent = "Session rejected";
    console.warn("[maTumbo Cast receiver] rejected message:", error?.message || error);
  },
});

try {
  receiver.start();
} catch (error) {
  status.textContent = "Cast receiver unavailable";
  console.error("[maTumbo Cast receiver] startup failed:", error);
}

window.__MATUMBO_CAST_RECEIVER__ = receiver;
