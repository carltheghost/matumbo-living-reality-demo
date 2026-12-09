# maTumbo Cast + XR — Authoritative M0 Source Map

**Audit baseline:** `main` at `553163f62f09c1750b24da94bb35526958cf4712`. Source files and line references below were fetched directly from this exact commit. Collaborator PR bodies identify claims to reconcile; they are not substitutes for source inspection.

## Executive determination

1. Root `index.html:4001` loads `src/main.js` as the canonical application module.
2. `src/main.js` owns the canonical Three.js scene, camera, renderer, OrbitControls, EffectComposer and animation loop.
3. XR **does have a production call site**: import at `src/main.js:8`, construction at `:9001–9011` with the existing renderer/scene/camera/controls/raycast targets, AR entry via Gesture Input at `:6573–6576`, VR entry via `person-studio:enter-vr` at `:9239`, and pagehide disposal at `:9302–9312`.
4. The exact screenshot **WORLD PROJECTION — Lens** card, its three exact callbacks, and the sentence **Browser only. No casting, projector hardware or XR.** were not located in the audited repository. The hosted panel source, hosting app and hosted-build equivalence are **not verified**. A negative repository search is not proof the panel lives outside the repository.
5. `#device-projection-console` and `#world-events-projection` are distinct components, not established as the screenshot panel. Do not edit either as a substitute.

## 1. Bootstrap and renderer

- `index.html:4001`: module script loads `./src/main.js?v=20260924-aspectus1`; lines 4002–4004 load separate bridge, command-deck and mobile-chrome modules.
- `src/main.js:266`: `new THREE.Scene()`.
- `:270`: `new THREE.PerspectiveCamera(52, innerWidth/innerHeight, 0.1, 220)`.
- `:274–285`: WebGLRenderer construction, pixel ratio, size, output/tone mapping and insertion.
- `:303–308`: canonical `OrbitControls(camera, renderer.domElement)`.
- `:310–313`: EffectComposer and RenderPass, optional bloom.
- `:9051+`: canonical `animate()` loop.
- `:9302–9312`: pagehide cleanup, including `immersiveSession.destroy()`, Gesture Input and Reality Assembly.

Evidence:
- [index.html bootstrap](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/index.html#L3995-L4005)
- [main renderer setup](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L260-L320)
- [animation loop](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L9048-L9075)
- [pagehide cleanup](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L9295-L9315)

## 2. XR production call graph

- `src/main.js:8` imports `createImmersiveSession` from `src/render/immersive-session.js`.
- `:9001–9011` instantiates one controller with the canonical `THREE`, `renderer`, `scene`, `camera`, `controls` and `raycastTargets`. Its selection callback routes into existing Reality Assembly, Person Studio, Block World, Sports and Rooms owners.
- `:6573–6576` creates Gesture Input with `requestImmersive: () => immersiveSession.start('immersive-ar')`.
- `:9239` listens for `person-studio:enter-vr` and calls `immersiveSession.start('immersive-vr')`.
- `:9302–9312` destroys the controller on pagehide.
- `src/render/immersive-session.js` implements capability checks, WebXR `requestSession`, controller wiring, session-end handling and desktop restoration.

Evidence:
- [XR import](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L1-L12)
- [XR construction](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L8995-L9020)
- [AR entry](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L6565-L6585)
- [VR entry and Reality Assembly mount](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L9210-L9245)
- [immersive-session.js](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/immersive-session.js)

**Proof boundary:** production import, construction and AR/VR event handlers exist. This does not prove the screenshot card invokes them, that the visible UI reaches them on every device, or that a physical Quest/AR headset successfully starts and maintains a session.

## 3. Reality Lens and projection ownership

- `src/main.js:25` imports `createRealityAssembly` from `src/render/reality-assembly.js`; around `:9207` it creates it with the same renderer, scene, camera, controls, world and raycast targets.
- `src/render/reality-assembly.js`: spatial Lens assembly, camera/orbit, focus/approach and object interactions.
- `src/render/reality-assembly-scene.js`: spatial scene/layout builder.
- `src/domains/reality-lens-engine.js`: Lens grouping and object response/presentation rules.
- `src/render/projection-session.js`: local read-only projection composition; not a Cast sender, Web Receiver or hosted relay.
- `src/render/device-projection.js`: local device-profile inspection UI; its default boundary says external sync and XR sessions are not established.
- `src/projections/device-projection.js`: device metadata/preferences.

Evidence:
- [Reality Assembly import](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L20-L40)
- [Reality Assembly mount](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L9200-L9245)
- [Reality Assembly](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/reality-assembly.js)
- [Reality Assembly scene](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/reality-assembly-scene.js)
- [Reality Lens engine](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/domains/reality-lens-engine.js)
- [Projection session](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/projection-session.js)
- [Device projection UI](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/device-projection.js)

## 4. Existing movement and manipulation — three layers

### Layer 1: canonical main-world navigation
- `src/main.js:303–308`: OrbitControls on the canonical camera and renderer canvas.
- `:6573–6632`: Gesture Input feeds bounded pose metadata into the same `cameraMotion` accumulator; its immersive request uses the existing XR controller.
- `:9051+` and around `:9185`: animation loop updates camera motion and renders the canonical scene.
- This is camera navigation/gesture motion, not proof of a persistent walking avatar.

### Layer 2: object manipulation
- `src/main.js:27` imports Three.js `TransformControls`.
- `:467–468` passes it to Block World.
- `src/render/block-world.js` receives the class, camera and DOM element.
- `src/render/manipulate-controls.js` creates/manages the gizmo.
- This manipulates selected objects, not avatar locomotion.

Evidence: [main TransformControls wiring](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/main.js#L450-L480) · [manipulate-controls.js](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/manipulate-controls.js) · [block-world.js](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/src/render/block-world.js)

### Layer 3: standalone Field Lab
- `services/vivo/web/studio.html` is a separate standalone page with its own `#field` canvas, UI and local engine/navigation implementation.
- It is not the canonical `src/main.js` renderer. Do not copy its renderer or create a second Reality Lens world. Only separable movement/input behavior may be ported later through the canonical renderer and ViewContext.

Evidence: [studio.html](https://github.com/carltheghost/matumbo-living-reality-demo/blob/553163f62f09c1750b24da94bb35526958cf4712/services/vivo/web/studio.html)

Rendering ownership: `src/render/block-world.js` = Block World surface; `src/render/reality-assembly-scene.js` = Lens spatial scene; `src/render/manipulate-controls.js` = object gizmo. PR #205's new movement adapter and six subscriptions are not part of the audited main baseline until merged.

## 5. Exact screenshot panel and limitation search

At audited main `553163f62f09c1750b24da94bb35526958cf4712`, exact/near-exact repository searches were made for:
- `WORLD PROJECTION`
- `Project in this window`
- `Open Reality Lens`
- `Inspect the world`
- `Browser only. No casting`
- `No casting, projector hardware or XR`
- `First Agency mission`

No exact card markup, exact action handler or exact Browser-only sentence was found in the inspected repository/search results.

Distinct lookalikes:
- `index.html` styles `#device-projection-console` around lines 1865–1890, mounted by `src/render/device-projection.js`.
- `index.html` styles `#world-events-projection` around lines 1570–1589, a World Events projection panel.
Neither is evidenced as the screenshot's **WORLD PROJECTION — Lens** card.

**Determination:** exact screenshot panel file = **not located in audited repository**. Whether it lives in another hosted app/repository or generated/remote shell = **not verified**. Hosting app, hosted entry point, exact callbacks and limitation-string source = **not verified**. Live Lens and Foundry hosted-source/build equivalence = **not verified**. No limitation text is changed.

## 6. Reconciliation of all four M0 reports

| Report | Reported finding | Direct-source reconciliation |
|---|---|---|
| Eli / PR #205 | main.js bootstrap; PerspectiveCamera(52); production XR; AR gesture and VR Person Studio; three movement layers; panel not located | Confirmed for bootstrap/camera/XR/AR/VR and the three existing movement/manipulation layers. PR #205's six new ViewContext subscriptions are branch work, not baseline main evidence. |
| Elia / PR #204 | exact screenshot panel absent from demo repo; candidate renderer/projection paths; hosted Lens/Foundry inaccessible; limitation unchanged | Confirmed for candidate paths and not-found result. Hosted app/build equivalence remains unverified. |
| Elisa / PR #206 | M0 task was SessionContract spec, not panel trace | No panel-trace finding attributed to Elisa. Her SessionContract work is separate M1 scope and does not locate the card. |
| Eliana / PR #202 | production XR import/init, renderer setup, animation loop, pagehide cleanup; panel unresolved; hosted equivalence unverified | Confirmed at direct main source references in sections 1–2. |

### Conflicts resolved
1. Earlier assertion “XR has no production call site” is false. Main imports at line 8, instantiates at line 9001, wires AR and VR entry events and disposes on pagehide.
2. “XR exists only in tests” is false; the production constructor call is direct evidence.
3. Camera detail is settled: `PerspectiveCamera(52, ...)` at main line 270.
4. Field Lab is not the main-world navigation engine. It is a separate standalone page. Main OrbitControls/gesture camera motion and TransformControls object manipulation are separate existing layers.
5. Similar names do not identify the screenshot card. Device Projection and World Events Projection have different IDs and responsibilities.
6. Elisa's scope is not a conflicting panel report; her M0 work was contract specification only.

## 7. Open questions / evidence still required

1. Which hosted application serves the screenshot's Lens card?
2. Exact deployed HTML/JS entry point and deployment/build identifier?
3. Exact source and callbacks for the three displayed actions?
4. Which source produces the Browser-only sentence?
5. Is the hosted Live Lens build commit-equivalent to this repo baseline?
6. Is Foundry a separate frontend or proxy for this panel?
7. Are AR/VR event handlers reachable from the current visible UI on physical devices?
8. Does the canonical Lens render and accept controller input on a physical Quest? Source inspection does not establish this.

## 8. Accountability and evidence standard

Elias is the single accountable M0 consolidator. This map uses direct paths and fetched source at the stated baseline. Collaborator PR descriptions are treated as claims to reconcile, not proof. Hosted-source claims require direct hosted asset evidence or a deployment/source identifier. Physical-device claims require runtime/device evidence.

Do not remove or rewrite the Browser-only limitation until the exact screenshot component is located and replacement capabilities pass acceptance.
