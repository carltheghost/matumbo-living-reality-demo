/** Choose a local vision delegate after explicit tracker startup. Software
 * WebGL competes with the existing world and video compositor for CPU work;
 * keep inference in its CPU worker instead of compiling a software GPU graph.
 * The renderer string is used only here, never returned, stored or uploaded. */
function delegateForContext(gl) {
  if (!gl) return null;
  const details = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(gl.getParameter(details?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? '');
  return /swiftshader|llvmpipe|softpipe|software\s+(?:rasterizer|renderer)|microsoft basic render/i.test(renderer) ? 'CPU' : 'GPU';
}

/** Reuse the world's already-created context. This runs only when a controller
 * explicitly starts its worker; no model or extra graphics context is created.
 * Only the delegate enum crosses the worker boundary. Unknown hosts retain the
 * worker's local capability check. */
export function getVisionRendererDelegate(renderer = globalThis.__TUMBO_WORLD_RENDERER__) {
  try { return delegateForContext(renderer?.getContext?.()); }
  catch { return null; }
}

export function createVisionWorkerContext({ Canvas = globalThis.OffscreenCanvas, delegate } = {}) {
  if (typeof Canvas !== 'function') return { delegate: 'CPU', canvas: undefined };
  let canvas;
  try { canvas = new Canvas(1, 1); }
  catch { return { delegate: 'CPU', canvas: undefined }; }
  // Software WebGL initialization can itself exhaust a model-load deadline.
  // The model receives its own canvas, but a known host needs no second probe.
  if (delegate === 'CPU' || delegate === 'GPU') return { delegate, canvas };
  try {
    return { delegate: delegateForContext(canvas.getContext('webgl2')) ?? 'CPU', canvas };
  } catch {
    return { delegate: 'CPU', canvas };
  }
}
