/** Cast sender/receiver protocol. Transport is the Cast SDK custom namespace only. */
export const CAST_NAMESPACE = "urn:x-cast:com.matumbo.living-reality.presentation.v1";
export const CAST_PROTOCOL_VERSION = 1;
export const CAST_MESSAGE_TYPES = Object.freeze([
  "HELLO", "HELLO_REQUEST", "SESSION_OFFER", "SESSION_ACCEPTED", "CHALLENGE",
  "RECEIVER_PROOF", "OWNER_PROOF", "RECEIVER_ACKNOWLEDGMENT", "OWNER_ACKNOWLEDGED", "AUTHENTICATED", "COMMAND",
  "COMMAND_RESULT", "REVOKE", "REVOKED", "ERROR",
]);
export const CAST_MESSAGE_MAX_BYTES = 48 * 1024;

const TYPES = new Set(CAST_MESSAGE_TYPES);

export function createCastMessage(type, payload = {}) {
  if (!TYPES.has(type)) throw new TypeError("Unsupported Cast message type");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("Cast message payload must be an object");
  }
  const message = Object.freeze({
    schema: "matumbo.cast-message/v1",
    protocolVersion: CAST_PROTOCOL_VERSION,
    type,
    payload: Object.freeze({ ...payload }),
  });
  assertCastMessageSize(message);
  return message;
}

export function parseCastMessage(value) {
  let message = value;
  if (typeof message === "string") {
    if (message.length > CAST_MESSAGE_MAX_BYTES) throw new RangeError("CAST_MESSAGE_TOO_LARGE");
    try { message = JSON.parse(message); } catch { throw new TypeError("CAST_MESSAGE_INVALID_JSON"); }
  }
  if (!message || typeof message !== "object" || Array.isArray(message)
      || message.schema !== "matumbo.cast-message/v1"
      || message.protocolVersion !== CAST_PROTOCOL_VERSION
      || !TYPES.has(message.type)
      || !message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    throw new TypeError("CAST_MESSAGE_INVALID");
  }
  assertCastMessageSize(message);
  return message;
}

export function assertCastMessageSize(message) {
  const bytes = new TextEncoder().encode(JSON.stringify(message)).byteLength;
  if (bytes > CAST_MESSAGE_MAX_BYTES) throw new RangeError("CAST_MESSAGE_TOO_LARGE");
  return bytes;
}

export function createEphemeralEndpointId(prefix, cryptoProvider = globalThis.crypto) {
  if (typeof prefix !== "string" || !/^[a-z][a-z0-9-]{0,20}$/i.test(prefix)) {
    throw new TypeError("Endpoint ID prefix is invalid");
  }
  if (!cryptoProvider?.getRandomValues) throw new Error("Web Crypto is required");
  const bytes = cryptoProvider.getRandomValues(new Uint8Array(18));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return prefix + "-" + encoded;
}
