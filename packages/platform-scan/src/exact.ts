// Exact matching of values the caller holds (real tokens, contained secrets) in raw,
// base64, base64url, hex and URL-encoded form. Pure and synchronous: no engine, no I/O.
//
// Base64 text encodes each value differently depending on where in the encoded stream it
// starts, so each of the three alignments gets its own needle: the encoded characters that
// depend on the value's bytes alone. That finds a value inside a larger encoded blob (an
// `Authorization: Basic` header, a JSON body encoded whole), not only when encoded alone.

import { err, ok, type Result } from "@acharapakha/factory-kernel";

export const ENCODINGS = ["raw", "base64", "base64url", "hex", "url"] as const;
export type Encoding = (typeof ENCODINGS)[number];

/** A held value found in the input: which one (its index in `values`), how it was encoded, and where. Never the value. */
export interface ExactFinding {
  readonly kind: "exact";
  readonly value: number;
  readonly encoding: Encoding;
  /** Byte offset of the match in the input. */
  readonly offset: number;
}

export interface ExactLimits {
  readonly maxInputBytes: number;
  readonly maxValues: number;
  readonly maxValueBytes: number;
  readonly maxFindings: number;
}

export const EXACT_LIMITS: ExactLimits = {
  maxInputBytes: 8 * 1024 * 1024,
  maxValues: 64,
  maxValueBytes: 4096,
  maxFindings: 1000,
};

/** Shorter values would match by chance and leave no alignment-free base64 core. */
export const MIN_VALUE_BYTES = 8;

export type ExactError =
  | { readonly kind: "input-too-large"; readonly size: number; readonly limit: number }
  | { readonly kind: "too-many-values"; readonly count: number; readonly limit: number }
  | { readonly kind: "value-too-short"; readonly value: number; readonly minimum: number }
  | { readonly kind: "value-too-long"; readonly value: number; readonly limit: number }
  | { readonly kind: "too-many-findings"; readonly limit: number };

interface Needle {
  readonly value: number;
  readonly encoding: Encoding;
  readonly text: string;
}

/**
 * Finds every held value in `bytes`. Findings are ordered by offset, then value index,
 * then encoding (in `ENCODINGS` order); a match that two encodings share is reported once,
 * under the first.
 */
export function scanExact(
  bytes: Uint8Array,
  values: readonly (string | Uint8Array)[],
): Result<readonly ExactFinding[], ExactError> {
  if (bytes.byteLength > EXACT_LIMITS.maxInputBytes) {
    return err({ kind: "input-too-large", size: bytes.byteLength, limit: EXACT_LIMITS.maxInputBytes });
  }
  if (values.length > EXACT_LIMITS.maxValues) {
    return err({ kind: "too-many-values", count: values.length, limit: EXACT_LIMITS.maxValues });
  }
  const needles: Needle[] = [];
  for (const [index, value] of values.entries()) {
    const raw = typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value);
    if (raw.byteLength < MIN_VALUE_BYTES)
      return err({ kind: "value-too-short", value: index, minimum: MIN_VALUE_BYTES });
    if (raw.byteLength > EXACT_LIMITS.maxValueBytes) {
      return err({ kind: "value-too-long", value: index, limit: EXACT_LIMITS.maxValueBytes });
    }
    needles.push(...needlesFor(index, raw));
  }
  // latin1 maps each byte to one character, so string offsets are byte offsets.
  const haystack = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  const seen = new Set<string>();
  const findings: ExactFinding[] = [];
  for (const needle of needles) {
    for (let at = haystack.indexOf(needle.text); at !== -1; at = haystack.indexOf(needle.text, at + 1)) {
      const key = `${needle.value}:${at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (findings.length === EXACT_LIMITS.maxFindings)
        return err({ kind: "too-many-findings", limit: EXACT_LIMITS.maxFindings });
      findings.push({ kind: "exact", value: needle.value, encoding: needle.encoding, offset: at });
    }
  }
  return ok(findings.sort((a, b) => a.offset - b.offset || a.value - b.value || order(a.encoding) - order(b.encoding)));
}

function order(encoding: Encoding): number {
  return ENCODINGS.indexOf(encoding);
}

/** Needles in `ENCODINGS` order; one equal to an earlier needle of the same value is dropped. */
function needlesFor(value: number, raw: Buffer): Needle[] {
  const candidates: [Encoding, string][] = [["raw", raw.toString("latin1")]];
  for (const core of base64Cores(raw, "base64")) candidates.push(["base64", core]);
  for (const core of base64Cores(raw, "base64url")) candidates.push(["base64url", core]);
  candidates.push(["hex", raw.toString("hex")], ["hex", raw.toString("hex").toUpperCase()]);
  const url = percentEncode(raw, /[A-Za-z0-9\-_.!~*'()]/);
  // Form encoding (URLSearchParams, HTML forms): space as `+`, and only `*-._` left bare.
  const form = percentEncode(raw, /[A-Za-z0-9*\-._]/).replace(/%20/g, "+");
  for (const text of [url, form]) {
    candidates.push(["url", text], ["url", text.replace(/%[0-9A-F]{2}/g, (code) => code.toLowerCase())]);
  }
  const texts = new Set<string>();
  const needles: Needle[] = [];
  for (const [encoding, text] of candidates) {
    if (text === "" || texts.has(text)) continue;
    texts.add(text);
    needles.push({ value, encoding, text });
  }
  return needles;
}

/**
 * For each alignment (the value starting 0, 1 or 2 bytes into a 3-byte group), the
 * encoded characters whose 6 bits come from the value alone.
 */
function base64Cores(raw: Buffer, alphabet: "base64" | "base64url"): string[] {
  const cores: string[] = [];
  for (let shift = 0; shift < 3; shift += 1) {
    const encoded = Buffer.concat([Buffer.alloc(shift), raw])
      .toString(alphabet)
      .replace(/=+$/, "");
    const first = Math.ceil((8 * shift) / 6);
    const last = Math.floor((8 * (shift + raw.byteLength)) / 6); // exclusive
    cores.push(encoded.slice(first, last));
  }
  return cores;
}

/** Percent-encoding over bytes: characters matching `bare` kept, every other byte as `%XX`. */
function percentEncode(raw: Buffer, bare: RegExp): string {
  let out = "";
  for (const byte of raw) {
    const char = String.fromCharCode(byte);
    out += bare.test(char) ? char : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}
