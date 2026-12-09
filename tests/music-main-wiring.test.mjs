import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const musicSurface = await readFile(new URL('../src/render/music-object-surface.js', import.meta.url), 'utf8');

test('the live Music object owns the existing YouTube Reality Assembly surface', () => {
  assert.match(main, /import\s+\{\s*createMusicObjectSurface\s*\}\s+from\s+['"]\.\/render\/music-object-surface\.js['"]/);
  assert.match(main, /youtubeSurface\s*=\s*createMusicObjectSurface\(\{\s*documentRoot\s*:\s*document,searchAdapter:createAuthorizedYouTubeSearch\(\)\s*\}\)/);
  assert.match(main, /youtube:\s*'youtube-player-console'/);
  assert.match(main, /onPanelFrame:/);
  assert.match(main, /exposeRealityAssemblyFeaturePanel\(id\)/);
  assert.match(main, /createYoutube:\s*createYoutubeSurface/);
  assert.match(musicSurface, /panel\.id\s*=\s*'youtube-player-console'/);
  assert.match(musicSurface, /objectNative:\s*true/);
  assert.match(musicSurface, /matumbo:reality-lens-surface-attachment/);
});
