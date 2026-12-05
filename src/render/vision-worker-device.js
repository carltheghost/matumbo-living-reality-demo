/** Choose a local vision delegate after explicit tracker startup. Software
 * WebGL competes with the existing world and video compositor for CPU work;
 * keep inference in its CPU worker instead of compiling a software GPU graph.
 * The renderer string is used only here, never returned, stored or uploaded. */
export function createVisionWorkerContext({ Canvas = globalThis.OffscreenCanvas } = {}) {
  if (typeof Canvas !== 'function') return { delegate: 'CPU', canvas: undefined };
  const canvas = new Canvas(1, 1);
  try {
    const gl = canvas.getContext('webgl2');
    if (!gl) return { delegate: 'CPU', canvas };
    const details = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(details?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? '');
    if (/swiftshader|llvmpipe|softpipe|software\s+(?:rasterizer|renderer)|microsoft basic render/i.test(renderer)) {
      return { delegate: 'CPU', canvas };
    }
  } catch {
    return { delegate: 'CPU', canvas };
  }
  return { delegate: 'GPU', canvas };
}
