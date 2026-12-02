// Test-only loader hooks: map the bare "three" specifier to the vendored
// three.module.js so hand-presence tests run in plain node (no browser).
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const THREE_URL = pathToFileURL(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../vendor/three-r179.1/build/three.module.js"),
).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "three") {
    return { url: THREE_URL, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
