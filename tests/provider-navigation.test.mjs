import test from 'node:test';
import assert from 'node:assert/strict';
import { featureSelectionMayRefreshProvider } from '../src/domains/provider-navigation.js';

test('ordinary, restored and previously unknown handoffs cannot implicitly request a provider', () => {
  for (const method of ['button', 'keyboard', 'feature-navigator', 'feature-block', 'url', 'launch-kit-route', 'popstate', 'reality-assembly', 'connections', 'voice', 'new-plugin', '', null, undefined]) {
    assert.equal(featureSelectionMayRefreshProvider(method), false, String(method));
  }
});

test('the two explicit provider refresh intents remain enabled', () => {
  for (const method of ['provider-refresh', 'explicit-live-route']) assert.equal(featureSelectionMayRefreshProvider(method), true);
});
