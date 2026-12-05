import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const bridgeUrl = new URL('../src/render/reality-25-bridge.js', import.meta.url);

async function bridgeModel() {
  const bridge = await readFile(bridgeUrl, 'utf8');
  const modelImport = bridge.match(/import\s*\{\s*RealityField\s*\}\s*from\s*['"]([^'"]+)['"]/);
  assert.ok(modelImport, 'the existing bridge must use its RealityField model');
  // Native ESM resolves the real dependency closure. A remote raw-text module
  // cannot satisfy this local dependency contract.
  return import(new URL(modelImport[1], bridgeUrl).href);
}

test('the existing Reality .25 bridge resolves a local model and keeps direct folds and neighboring state', async () => {
  const { RealityField } = await bridgeModel();
  const field = new RealityField({ clock: () => 42 });
  assert.equal(field.realties.size, 18);
  assert.deepEqual(field.nucleus.vector, [0, 0, 0]);
  field.connect('R01', 'R07');
  field.connect('R07', 'R15');
  field.connect('R15', 'R18');
  assert.deepEqual(field.trace('R01', 'R18').path, ['R01', 'R07', 'R15', 'R18']);
  field.fold('R01', 'R18');
  assert.deepEqual(field.trace('R01', 'R18').path, ['R01', 'R18']);
  field.mutateReality('R08', { note: 'neighbor stays active' });
  field.enter('R07');
  const pulse = field.emit('R07', { type: 'pulse', payload: { strength: 3 } });
  assert.equal(pulse.type, 'pulse');
  assert.equal(field.getReality('R07').events.length, 1);
  assert.equal(field.getReality('R08').events.length, 0);
  field.step(.5);
  assert.equal(field.stats().totalTicks, 9);
  assert.equal(field.getReality('R08').localState.note, 'neighbor stays active');
  field.returnToNucleus();
  assert.equal(field.session.currentRealityId, null);
  assert.equal(field.realties.size, 18);
  assert.equal(field.stats().activeConnections, 4);
});

test('the local Reality .25 dependency files exactly match the recorded upstream Git blobs', async () => {
  const root = new URL('../vendor/matumbo-living-reality-25/', import.meta.url);
  const manifest = JSON.parse(await readFile(new URL('source-manifest.json', root), 'utf8'));
  assert.equal(manifest.commit, '910ffb9120d9ab434e5fcbf02003d632712b1070');
  assert.equal(manifest.files.length, 3);
  for (const file of manifest.files) {
    const bytes = await readFile(new URL(file.path, root));
    assert.equal(bytes.length, file.bytes, file.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256, file.path);
    assert.equal(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'), file.gitBlob, file.path);
  }
});
