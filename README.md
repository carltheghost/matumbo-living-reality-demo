# maTumbo Living Reality

An interactive 3D world with named, movable objects whose own controls open in place. Reality Lens keeps the existing Three.js scene, camera, native feature owners, and local history together. It includes rooms, personal avatar and wardrobe tools, chess, media, advisory agents, public-source observations, Creator designs, and simulated accounting.

## Open the project

- [Existing Living Reality site](https://carltheghost.github.io/matumbo-living-reality-demo/)
- [TriBrain verified status — 2026-12-14 (draft; Pages publication pending)](STATUS.md#tribrain-verified-status--2026-12-14)
- [Current local launch, provider bridge, and portable package guide](docs/CURRENT_LOCAL_WORKFLOWS.md)
- [Commit-specific review and verification reports](docs/reviews/)

The site serves the deployed build of `main`. A saved branch or passing local suite is not a live deployment; the Pages workflow verifies its exact public bundle and live source. Browser and Android evidence is recorded per commit. Physical cameras, human eye calibration, phone performance, and XR headsets require their own device checks.

## Work in the existing world

Choose a named object or use the feature directory. Open its details, operate its original controls, and keep neighboring and pinned objects active. View exposes camera options; touch and keyboard remain available, with reduced-motion support.

The reviewed feature integration keeps Rooms with its local conversations, Web + AI with Council/My GPT/Connections, and NFT Atelier with Creator/Ourplace. Hands & eyes shares the existing explicit camera/video source. Creator descriptors change supported local presentation only; their workflow steps require separate interaction.

TUMBO-SIM, Creator rewards, compute credits, contract markets, orders, and credit are local simulations. They use the canonical accounting owner and do not issue real assets, sign wallets, take custody, or settle real value. Public provider observations and optional model replies retain their own provenance and explicit controls.

## Run locally

With Node 22 or newer:

```sh
npm run dev
```

Open `http://127.0.0.1:8081/`. The existing static preview binds to loopback, serves the vendored Three.js modules, and tracks live source revisions. The Windows memory launcher remains available; `run_local.bat provider` adds the separately verified local provider bridge. See the current guide for ports, process ownership, storage, and packaging.

## Development

```sh
npm test
python3 scripts/package_demo.py /path/to/fresh-package-output
```

The renderer is pinned, vendored Three.js 0.179.1 with vanilla JavaScript. Features reuse their existing renderer and original DOM controls. There is one canonical economic owner; snapshots and local receipts are validated before replay. A deterministic static package includes the current phone routes and local vision assets with a file manifest and checksums.

Earlier cube-only packets and experimental surface implementations remain in project history. Current integrations and their architectural decisions are documented in `docs/reviews/`; historical screenshots are not relabeled as current verification.
