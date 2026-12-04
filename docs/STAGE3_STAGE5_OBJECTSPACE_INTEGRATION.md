# Stage 3 + Stage 5 — ObjectSpace Interiors and Presentation

Elia's #215 modules are absorbed:
- `src/render/object-space-information.js`: canonical generic projection and six evidence addresses.
- `src/render/object-space-artifacts.js`: reusable artifact factory.
- `src/presentation/object-space-presentation.js`: ViewContext-bound presentation snapshot and multi-endpoint publisher.

The running #219 renderer uses the same canonical ObjectSpace validation and object-native 3D artifacts. Endpoint publication is connected through `window.__MATUMBO_GET_VIEW_CONTEXT__` and authenticated endpoint adapters supplied by the host. Endpoint-specific session/receiver binding is permitted; world, object, revision, region and content must remain identical.

The publisher now rejects content substitution and requires endpoint-bound update sessions. It reports each receiver's delivery independently.

Physical Cast, QR, projector and XR endpoints still require actual adapter registration and device acceptance. No transport envelope alone is evidence of a working physical receiver.
