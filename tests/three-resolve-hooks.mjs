// Test-only loader hooks: map the bare "three" specifier to the vendored
// three.module.js so hand-presence tests run in plain node (no browser).
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

<<<<<<< HEAD
const THREE_URL = pathToFileURL(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../vendor/three-r179.1/build/three.module.js"),
).href;
=======
const THREE_URL = new URL("../vendor/three-r179.1/build/three.module.js", import.meta.url).href;
>>>>>>> aad7cd5 (Repair full-suite Block World, browser test resolution and stale helpers)

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "three") {
    return { url: THREE_URL, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
