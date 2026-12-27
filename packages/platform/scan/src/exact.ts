// Exact matching of values the caller holds (real tokens, contained secrets). Pure and
// synchronous: no engine, no I/O.
//
// Rather than listing the encodings of each value, the input is decoded to canonical views
// (src/decode.ts) and each value is searched raw in the input and in every view. So mixed-case
// hex, percent escapes in any case, partly percent-encoded values and wrapped base64 are found
// too, and an encoding inside another (URL-encoded base64, say) up to EXACT_DECODE_DEPTH.

import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { decodeViews } from "./decode.ts";

export const ENCODINGS = ["raw", "base64", "base64url", "hex", "url"] as const;
export type Encoding = (typeof ENCODINGS)[number];

/** A held value found in the input: which one (its index in `values`), how it was encoded, and where. Never the value. */
export interface ExactFinding {
  readonly kind: "exact";
  readonly value: number;
  /** `raw`, or the outermost encoding the value was found under. */
  readonly encoding: Encoding;
  /** Byte offset in the input where the match (or its encoded form) starts. */
  readonly offset: number;
}

export interface ExactLimits {
  readonly maxInputBytes: number;
  readonly maxValues: number;
  readonly maxValueBytes: number;
  readonly maxFindings: number;
  /** Bytes all decoded views may hold together: 8 times the input, plus 1 MiB. */
  readonly decodeBudgetFactor: number;
}

export const EXACT_LIMITS: ExactLimits = {
  maxInputBytes: 8 * 1024 * 1024,
  maxValues: 64,
  maxValueBytes: 4096,
  maxFindings: 1000,
  decodeBudgetFactor: 8,
};

/** Layers of encoding undone before searching: a value inside URL-encoded base64 is found. */
export const EXACT_DECODE_DEPTH = 2;

/** Shorter values would match by chance. */
export const MIN_VALUE_BYTES = 8;

export type ExactError =
  | { readonly kind: "input-too-large"; readonly size: number; readonly limit: number }
  | { readonly kind: "too-many-values"; readonly count: number; readonly limit: number }
  | { readonly kind: "value-too-short"; readonly value: number; readonly minimum: number }
  | { readonly kind: "value-too-long"; readonly value: number; readonly limit: number }
  | { readonly kind: "too-many-findings"; readonly limit: number }
  | { readonly kind: "decode-budget-exceeded"; readonly limit: number };

/**
 * Finds every held value in `bytes`. Findings are ordered by offset, then value index,
 * then encoding (in `ENCODINGS` order); a value found at one offset under several
 * encodings is reported once, under the first.
 */
export function scanExact(
  bytes: Uint8Array,
  values: readonly (string | Uint8Array | { readonly asciiCaseInsensitive: string })[],
): Result<readonly ExactFinding[], ExactError> {
  if (bytes.byteLength > EXACT_LIMITS.maxInputBytes) {
    return err({ kind: "input-too-large", size: bytes.byteLength, limit: EXACT_LIMITS.maxInputBytes });
  }
  if (values.length > EXACT_LIMITS.maxValues) {
    return err({ kind: "too-many-values", count: values.length, limit: EXACT_LIMITS.maxValues });
  }
  const foldAscii = (text: string) => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const needles: { text: string; fold: boolean }[] = [];
  for (const [index, value] of values.entries()) {
    const fold = typeof value === "object" && !(value instanceof Uint8Array);
    const original = fold ? value.asciiCaseInsensitive : value;
    const raw = typeof original === "string" ? Buffer.from(original, "utf8") : Buffer.from(original);
    if (raw.byteLength < MIN_VALUE_BYTES)
      return err({ kind: "value-too-short", value: index, minimum: MIN_VALUE_BYTES });
    if (raw.byteLength > EXACT_LIMITS.maxValueBytes) {
      return err({ kind: "value-too-long", value: index, limit: EXACT_LIMITS.maxValueBytes });
    }
    // latin1 maps each byte to one character, so string offsets are byte offsets.
    const text = raw.toString("latin1");
    needles.push({ text: fold ? foldAscii(text) : text, fold });
  }
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  const budget = EXACT_LIMITS.decodeBudgetFactor * bytes.byteLength + 1024 * 1024;
  const views = decodeViews(input, EXACT_DECODE_DEPTH, budget);
  if (!views.ok) return views;
  const texts: {
    text: string;
    encoding: Encoding;
    within: (index: number, length: number) => boolean;
    origin: (index: number) => number;
  }[] = [
    { text: input, encoding: "raw", within: () => true, origin: (index) => index },
    ...views.value.map((view) => ({ ...view, encoding: view.layer })),
  ];
  const found = new Map<string, ExactFinding>();
  const foldViews = needles.some((needle) => needle.fold);
  for (const { text, encoding, within, origin } of texts) {
    const folded = foldViews ? foldAscii(text) : text;
    for (const [value, { text: needle, fold }] of needles.entries()) {
      const haystack = fold ? folded : text;
      for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
        if (!within(at, needle.length)) continue;
        const offset = origin(at);
        const key = `${value}:${offset}`;
        const earlier = found.get(key);
        if (earlier !== undefined && order(earlier.encoding) <= order(encoding)) continue;
        if (earlier === undefined && found.size === EXACT_LIMITS.maxFindings) {
          return err({ kind: "too-many-findings", limit: EXACT_LIMITS.maxFindings });
        }
        found.set(key, { kind: "exact", value, encoding, offset });
      }
    }
  }
  return ok(
    [...found.values()].sort(
      (a, b) => a.offset - b.offset || a.value - b.value || order(a.encoding) - order(b.encoding),
    ),
  );
}

function order(encoding: Encoding): number {
  return ENCODINGS.indexOf(encoding);
}
