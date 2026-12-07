# Protected 3D inspection continuation of PR #243

Baseline: 24bdd37011c67d2076b1360ba5b1b468c7023d00. The 21 existing workflows refer to that exact baseline, not to this new patch.

This first slice adds an authenticated, opaque `object:contents` manifest path to the existing movement and ObjectSpace runtime, retains the plaintext guard for every non-authenticated path, and sends selected authorized detail only to the current geometry's explicitly supplied private sink. It invalidates the inspection at navigation/session changes and refuses changed parent, session, object or source revisions. Protected data never goes through the ordinary content loader or presentation publisher. The scope is intentionally limited to one region; nested entry is from a canonical parent route.

Required host contract: authenticated fetch, current principal/session, and a synchronous invalidation subscription that receives real logout, revocation and authority changes. The private surface must implement mountProtectedDetail and clearProtectedDetail. No default credentials, authority, crypto, production endpoints, or hosted deployment are introduced.

Run: `node --test tests/object-space-runtime.test.mjs`.

The added tests use a synthetic HTTP-shaped transport and staged geometry (not native browser or real crypto). Existing real HTTPS fixture tests remain separate. The next gate is mounting the private surface in src/main.js and exercising the combined real TLS + renderer journey, including keyboard/touch, neighbors/pins and physical phone. Do not claim production acceptance or merge/deploy on the basis of this slice.
