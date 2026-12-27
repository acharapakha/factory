// Exact-value redaction: values registered by the process that holds them (a runner's own login or run
// token) are searched for in every string before export, raw and in their common encodings. They never
// leave this process.

import { validateId } from "@acharapakha/factory-contracts";
import { EXACT_LIMITS, MIN_VALUE_BYTES, scanExact } from "@acharapakha/factory-platform/scan";

type Token = Uint8Array | { readonly asciiCaseInsensitive: string };
const tokens = new Map<string, Token>();
const encoder = new TextEncoder();

/**
 * Registers a value to redact from telemetry under `handleId`, and returns the function that removes it.
 * Throws on a malformed handle, a handle already registered, a value too short to match safely or too long,
 * or more values than the exact matcher takes.
 */
export function registerExactRedactionToken(handleId: string, token: Token): () => void {
  if (!validateId(handleId)) throw new Error("registerExactRedactionToken: handleId is not an identifier");
  if (tokens.has(handleId)) throw new Error("registerExactRedactionToken: handleId is already registered");
  const value = token instanceof Uint8Array ? token : token.asciiCaseInsensitive;
  const size = Buffer.byteLength(value);
  if (size < MIN_VALUE_BYTES || size > EXACT_LIMITS.maxValueBytes) {
    throw new Error("registerExactRedactionToken: token length is out of range");
  }
  if (tokens.size >= EXACT_LIMITS.maxValues) throw new Error("registerExactRedactionToken: too many tokens");
  const held = typeof value === "string" ? { asciiCaseInsensitive: value } : Uint8Array.from(value);
  tokens.set(handleId, held);
  return () => {
    if (tokens.get(handleId) === held) tokens.delete(handleId);
    if (held instanceof Uint8Array) held.fill(0);
  };
}

/** True when `value` holds a registered token in any encoding the exact matcher decodes, or cannot be checked. */
export function holdsToken(value: string): boolean {
  if (tokens.size === 0) return false;
  const found = scanExact(encoder.encode(value), [...tokens.values()]);
  return !found.ok || found.value.length > 0;
}
