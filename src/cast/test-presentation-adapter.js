/**
 * Deterministic in-memory presentation adapter for Cast transport tests.
 * This is not a world renderer and must never be described as a real cast.
 */
function freeze(value) {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === "object") {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  }
  return value;
}

export function createTestPresentationAdapter({ worldId, worldVersion } = {}) {
  if (typeof worldId !== "string" || !worldId || typeof worldVersion !== "string" || !worldVersion) {
    throw new TypeError("Test adapter requires a pinned world identity");
  }
  let session = null;
  let receiverId = null;
  let snapshot = null;
  let connected = false;
  const events = [];

  function record(type, detail = null) {
    events.push(freeze({ type, detail }));
  }

  return Object.freeze({
    async attach({ session: grant, receiverId: endpointId, readOnly = true } = {}) {
      if (!grant || grant.worldId !== worldId || grant.worldVersion !== worldVersion) {
        throw new Error("TEST_ADAPTER_WORLD_BINDING_MISMATCH");
      }
      if (readOnly !== true) throw new Error("TEST_ADAPTER_MUST_REMAIN_READ_ONLY");
      session = grant;
      receiverId = endpointId;
      connected = true;
      record("attached", { sessionId: grant.sessionId, receiverId });
      return true;
    },
    async acceptSnapshot(next) {
      if (!connected || !session) throw new Error("TEST_ADAPTER_NOT_ATTACHED");
      if (next?.worldId !== worldId || next?.worldVersion !== worldVersion
          || next?.sessionId !== session.sessionId) {
        throw new Error("TEST_ADAPTER_SNAPSHOT_BINDING_MISMATCH");
      }
      snapshot = freeze(next);
      record("snapshot", { viewRevision: next.viewRevision ?? null });
      return snapshot;
    },
    async applyViewUpdate(update) {
      if (!connected || !snapshot) throw new Error("TEST_ADAPTER_SNAPSHOT_REQUIRED");
      if (update?.worldId !== worldId || update?.worldVersion !== worldVersion
          || update?.sessionId !== session.sessionId
          || update?.baseRevision !== snapshot.viewRevision
          || update?.viewRevision !== snapshot.viewRevision + 1) {
        throw new Error("TEST_ADAPTER_STALE_OR_UNBOUND_UPDATE");
      }
      snapshot = freeze({
        ...snapshot,
        ...(update.camera ? { camera: update.camera } : {}),
        ...(Object.hasOwn(update, "selectedObjectId") ? { selectedObjectId: update.selectedObjectId } : {}),
        viewRevision: update.viewRevision,
      });
      record("view-update", { viewRevision: update.viewRevision });
      return snapshot;
    },
    async selectObject(selectedObjectId, _receipt, update = null) {
      if (!connected || !snapshot) throw new Error("TEST_ADAPTER_SNAPSHOT_REQUIRED");
      if (update) return this.applyViewUpdate(update);
      snapshot = freeze({ ...snapshot, selectedObjectId });
      record("selection", { selectedObjectId });
      return snapshot;
    },
    async inspectObject(detail) {
      if (!connected) throw new Error("TEST_ADAPTER_NOT_ATTACHED");
      record("inspect", detail);
      return true;
    },
    async detach({ reason = "detached" } = {}) {
      connected = false;
      session = null;
      receiverId = null;
      snapshot = null;
      record("detached", { reason });
      return true;
    },
    getSnapshot() {
      return freeze({
        adapter: "test-only-in-memory",
        fixtureOnly: true,
        connected,
        receiverId,
        sessionId: session?.sessionId ?? null,
        worldId,
        worldVersion,
        snapshot,
        events: [...events],
      });
    },
  });
}
