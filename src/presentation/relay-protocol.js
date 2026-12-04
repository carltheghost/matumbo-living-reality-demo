/** Shared browser/projector relay contract. The relay forwards opaque envelopes only. */
export const RELAY_PROTOCOL = "matumbo.presentation-relay/v1";
export const RELAY_MAX_MESSAGE_BYTES = 48 * 1024;
export const RELAY_MAX_SESSION_SECONDS = 10 * 60;
export const RELAY_ROLES = Object.freeze(["presenter", "receiver"]);

export function createRelayEnvelope(type, payload) {
  if (typeof type !== "string" || !/^[a-z][a-z0-9.-]{0,40}$/.test(type)) throw new TypeError("Invalid relay message type");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new TypeError("Relay payload must be an object");
  const envelope = Object.freeze({ schema: RELAY_PROTOCOL, type, payload: Object.freeze({ ...payload }) });
  assertRelaySize(envelope);
  return envelope;
}

export function parseRelayEnvelope(value) {
  const envelope = typeof value === "string" ? JSON.parse(value) : value;
  if (!envelope || envelope.schema !== RELAY_PROTOCOL || typeof envelope.type !== "string"
      || !envelope.payload || typeof envelope.payload !== "object" || Array.isArray(envelope.payload)) {
    throw new TypeError("RELAY_ENVELOPE_INVALID");
  }
  assertRelaySize(envelope);
  return envelope;
}

export function assertRelaySize(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value)).byteLength;
  if (bytes > RELAY_MAX_MESSAGE_BYTES) throw new RangeError("RELAY_MESSAGE_TOO_LARGE");
  return bytes;
}

export function parseRelayFragment(hash) {
  const params = new URLSearchParams(String(hash ?? "").replace(/^#/, ""));
  const room = params.get("room");
  const join = params.get("join");
  const key = params.get("key");
  if (!room || !/^[A-Za-z0-9_-]{20,64}$/.test(room)
      || !join || !/^[A-Za-z0-9_-]{32,128}$/.test(join)
      || !key || !/^[A-Za-z0-9_-]{32,128}$/.test(key)) {
    throw new TypeError("RELAY_PAIRING_FRAGMENT_INVALID");
  }
  return Object.freeze({ room, join, key });
}
