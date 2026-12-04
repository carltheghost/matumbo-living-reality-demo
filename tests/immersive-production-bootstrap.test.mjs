import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8");
const immersive = await readFile(new URL("../src/render/immersive-session.js", import.meta.url), "utf8");

test("production bootstrap initializes exactly one VR-first controller on canonical world objects", () => {
  assert.match(main, /import \{ createImmersiveSession \} from ['"].*immersive-session\.js\?v=20261204-vr-first1['"]/);
  assert.equal((main.match(/createImmersiveSession\s*\(/g) ?? []).length, 1);
  assert.match(main, /createImmersiveSession\(\{\s*THREE,\s*allowedModes:\s*\[['"]immersive-vr['"]\],\s*renderer,\s*scene,\s*camera,\s*controls,\s*targets:\s*raycastTargets/s);
  assert.match(main, /renderer\.setAnimationLoop\(animate\)/);
  assert.match(main, /immersiveSession\.destroy\(\)/);
});

test("immersive controller accepts existing renderer objects and never constructs a second world", () => {
  assert.match(immersive, /renderer\.xr\.enabled\s*=\s*true/);
  assert.doesNotMatch(immersive, /new THREE\.WebGLRenderer|new THREE\.Scene|new THREE\.PerspectiveCamera/);
  assert.match(immersive, /renderer\.xr\.setSession\(nextSession\)/);
  assert.match(immersive, /ray\.intersectObjects\(targets, false\)/);
});

test("production XR mode remains VR-only until the separate AR acceptance gate", () => {
  assert.match(main, /allowedModes:\s*\[['"]immersive-vr['"]\]/);
  assert.match(immersive, /if \(!permittedModes\.includes\(mode\)\)/);
  assert.match(immersive, /AR deferred until VR acceptance/);
});
