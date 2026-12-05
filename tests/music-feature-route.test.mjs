import test from 'node:test';
import assert from 'node:assert/strict';
import {FEATURE_DEFINITIONS, readRequestedFeature, resolveFeatureId} from '../src/render/feature-navigator.js';

test('Music launch and invitation routes resolve to the existing YouTube object', () => {
  for (const alias of ['music', 'youtube']) {
    for (const suffix of ['', '#music-ticket=test-capability']) {
      const location = new URL('http://127.0.0.1:8080/?feature=' + alias + suffix);
      assert.equal(readRequestedFeature(location), 'youtube');
      assert.equal(location.hash, suffix, 'Routing leaves ticket consumption to the authority client');
    }
    for (const hash of ['#' + alias, '#feature=' + alias]) {
      assert.equal(readRequestedFeature(new URL('http://localhost/' + hash)), 'youtube');
    }
    assert.equal(resolveFeatureId(alias), 'youtube');
  }
});

test('route aliasing preserves every existing feature and rejects unknown identities', () => {
  for (const {id} of FEATURE_DEFINITIONS) {
    assert.equal(resolveFeatureId(id), id);
    assert.equal(readRequestedFeature(new URL('http://localhost/?feature=' + id + '#feature=music')), id);
  }
  for (const invalid of ['', null, undefined, '__proto__', 'constructor', 'Music', 'music/other', 'youtube/../music']) {
    assert.equal(resolveFeatureId(invalid), null);
  }
  assert.equal(readRequestedFeature(new URL('http://localhost/#music-ticket=test-capability')), null);
});
