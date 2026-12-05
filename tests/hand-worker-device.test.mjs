import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createVisionWorkerContext } from '../src/render/vision-worker-device.js';

function canvasClass(renderer, { unavailable = false, masked = false } = {}) {
  return class Canvas {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext(type) {
      assert.equal(type, 'webgl2');
      return unavailable ? null : {
        RENDERER: 1,
        getExtension: () => masked ? null : { UNMASKED_RENDERER_WEBGL: 2 },
        getParameter: () => renderer,
      };
    }
  };
}

async function productionWorker(kind, { renderer = 'ANGLE (Intel, hardware renderer)', gpuStalls = false,
  gpuRejects = false, cpuRejects = false, requestedDelegate = 'GPU' } = {}) {
  const source = await readFile(new URL(`../src/render/${kind}-detector-worker.js`, import.meta.url), 'utf8');
  const calls = [], messages = [], listeners = new Map();
  const Canvas = canvasClass(renderer);
  const runtime = {
    FilesetResolver: { forVisionTasks: async path => ({ path }) },
    [kind === 'hand' ? 'HandLandmarker' : 'FaceLandmarker']: {
      async createFromOptions(vision, options) {
        calls.push({ vision, options });
        if (options.baseOptions.delegate === 'GPU') {
          if (gpuStalls) return new Promise(() => {});
          if (gpuRejects) throw Error('GPU rejected');
        } else if (cpuRejects) throw Error('CPU rejected');
        return { detectForVideo: () => ({}), setOptions: async () => {}, close() {} };
      },
    },
  };
  const context = {
    OffscreenCanvas: Canvas,
    addEventListener: (type, handler) => listeners.set(type, handler),
    postMessage: message => messages.push(message),
    async __import(specifier) {
      if (specifier === './vision-worker-device.js') return {
        createVisionWorkerContext: () => createVisionWorkerContext({ Canvas }),
      };
      assert.equal(specifier, 'fixture:local-runtime');
      return runtime;
    },
  };
  context.self = context;
  context.globalThis = context;
  // Run the actual classic-worker entry. Only local module loading and model
  // construction are fixtures; its messages, delegate and options are real.
  runInNewContext(source.replace(/\bimport\s*\(/g, '__import('), context);
  const data = kind === 'hand'
    ? { id: 1, type: 'init', runtimeUrl: 'fixture:local-runtime', wasmPath: '/local/wasm/', modelPath: '/local/hand.task', numHands: 2 }
    : { id: 1, type: 'init', delegate: requestedDelegate,
      assets: { moduleUrl: 'fixture:local-runtime', wasmUrl: '/local/wasm/', modelUrl: '/local/face.task' },
      options: { runningMode: 'VIDEO', numFaces: 2, minFaceDetectionConfidence: .7 } };
  (listeners.get('message') ?? context.onmessage)({ data });
  await new Promise(resolve => setImmediate(resolve));
  return { calls, messages };
}

for (const renderer of ['ANGLE (Google, Vulkan (SwiftShader Device))', 'llvmpipe (LLVM)', 'softpipe', 'Software Rasterizer']) {
  for (const kind of ['hand', 'eye']) test(`${kind} worker starts the real CPU path when ${renderer} cannot complete a GPU graph`, async () => {
    const { calls, messages } = await productionWorker(kind, { renderer, gpuStalls: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options.baseOptions.delegate, 'CPU');
    assert.equal(calls[0].options.baseOptions.modelAssetPath, `/local/${kind === 'hand' ? 'hand' : 'face'}.task`);
    assert.equal(calls[0].options.runningMode, 'VIDEO');
    assert.equal(calls[0].vision.path, '/local/wasm');
    assert.equal(messages[0]?.result.delegate, kind === 'hand' ? 'CPU-worker' : 'CPU');
    assert.equal(JSON.stringify(messages).includes(renderer), false, 'device renderer identity stays inside its worker');
  });
}

for (const kind of ['hand', 'eye']) test(`${kind} worker keeps hardware GPU inference and model options`, async () => {
  const { calls, messages } = await productionWorker(kind);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.baseOptions.delegate, 'GPU');
  assert.equal(calls[0].options[kind === 'hand' ? 'numHands' : 'numFaces'], 2);
  assert.equal(messages[0]?.result.delegate, kind === 'hand' ? 'GPU-worker' : 'GPU');
});

test('hardware hand GPU rejection retains the bounded CPU fallback', async () => {
  const { calls, messages } = await productionWorker('hand', { gpuRejects: true });
  assert.deepEqual(calls.map(row => row.options.baseOptions.delegate), ['GPU', 'CPU']);
  assert.equal(messages[0]?.result.delegate, 'CPU-worker');
});

test('eye worker respects an explicitly selected CPU fallback on hardware', async () => {
  const { calls, messages } = await productionWorker('eye', { requestedDelegate: 'CPU' });
  assert.equal(calls[0].options.baseOptions.delegate, 'CPU');
  assert.equal(messages[0]?.result.delegate, 'CPU');
});

test('failed software CPU initialization reports failure without repeatedly retrying the same delegate', async () => {
  const { calls, messages } = await productionWorker('hand', { renderer: 'SwiftShader', cpuRejects: true });
  assert.equal(calls.length, 1);
  assert.equal(messages[0]?.error.code, 'model_unavailable');
});

test('unavailable WebGL selects CPU while a masked renderer retains the hardware-first behavior', () => {
  assert.equal(createVisionWorkerContext({ Canvas: undefined }).delegate, 'CPU');
  assert.equal(createVisionWorkerContext({ Canvas: canvasClass('', { unavailable: true }) }).delegate, 'CPU');
  assert.equal(createVisionWorkerContext({ Canvas: canvasClass('WebKit WebGL', { masked: true }) }).delegate, 'GPU');
});
