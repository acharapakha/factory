import { createHash } from "node:crypto";
import { canonicalJson, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";

// Contract interfaces have no index signature. Narrow them before the canonical encoder checks plain data.
export function isJson(value: unknown): value is JsonValue {
  if (value === null || typeof value === "number" || typeof value === "string" || typeof value === "boolean")
    return true;
  return typeof value === "object" && Object.values(value).every(isJson);
}

export function fingerprint(value: unknown) {
  if (!isJson(value)) throw new TypeError("Ship evidence must be JSON");
  return digest(value);
}

// This failure type stops retries even when the approval was already consumed.
export class IDEMPOTENCY_CONFLICT extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT";
  readonly nonRetryable = true;
}

// UUIDv5 in a private namespace for stable ship record IDs.
const namespace = Buffer.from("d0c4ef52fb084c089c6a9cbea8adc873", "hex");

export function recordId(name: JsonValue): string {
  const bytes = createHash("sha1").update(namespace).update(canonicalJson(name)).digest();
  bytes[6] = ((bytes[6] ?? 0) & 15) | 80;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128;
  const hex = bytes.toString("hex", 0, 16);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
