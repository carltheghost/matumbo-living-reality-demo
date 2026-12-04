# ObjectSpace v1 — Public Interface and Placement Ownership

The only public object identity/content contract is `src/domains/object-space.js` on main. It validates canonical object/anchor connections and source-addressed evidence, history and nested-object content. Empty or malformed interiors fail closed.

## Placement owner

The canonical placement implementation is #219 `src/domains/home-anchor.js`, using `matumbo.home-anchor/v1`. #218 does not introduce a second placement schema or independent CAS implementation.

The required placement semantics are:
- Parent-relative local transform and parent object identity.
- Owner identity bound to the canonical object record.
- One monotonic placement revision.
- Permanent relocation only by the canonical owner, with expected-revision compare-and-swap.
- Drift threshold `Dmax = 0.05 × S`, where S is the largest positive local scale component.
- Euclidean positional distance in parent-local coordinates; rotation and scale drift are independently checked.
- Renderer restoration is temporary visual reconciliation; it cannot commit a permanent relocation or increment the canonical placement revision.
- Browser localStorage is only a cache. Cross-device canonical persistence requires an authenticated durable source.

## Runtime owner

#219 `src/render/world-movement.js` owns camera and locomotion. #219 `src/render/object-space-runtime.js` owns the public ObjectSpace navigation facade. Interior safety, content projection and hierarchy are subordinate modules:
- `src/render/interior-navigation-safety.js`
- `src/render/object-interior-content.js`
- `src/render/object-interior-hierarchy.js`
- `src/render/object-interior.js`
- `src/domains/object-interior.js`

No parallel runtime or placement schema is authorized.
