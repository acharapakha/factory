// Decodes text to canonical forms, so a value is matched however it was encoded: base64 and
// base64url (any alignment, wrapped lines joined), hex (any case) and percent-encoding (any
// case, partial or whole, with or without `+` for space). Each view keeps a map back to byte
// offsets in the original input. Views nest: printable decoded text is decoded again, up to the
// depth asked for, so the scanner can tell when decoding could go deeper than it allows.
//
// Every decoded segment of one kind is joined into one view (separated by NUL, which no run
// crosses), so memory stays proportional to the input however many small runs it has. Runs are
// found by hand in one pass: a regular expression over a multi-megabyte run overflows the stack.

import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

export type Layer = "base64" | "base64url" | "hex" | "url";

export interface View {
  /** The decoded segments of one layer, as latin1 text (one character per byte), NUL-separated. */
  readonly text: string;
  /** 1 for text decoded from the input, 2 for text decoded from that, and so on. */
  readonly depth: number;
  /** The encoding of the outermost layer: the one found in the input itself. */
  readonly layer: Layer;
  /** How many segments have at least 90% printable UTF-8 bytes: only these are decoded again. */
  readonly printableSegments: number;
  /** Whether `length` characters from `index` lie inside one segment (a match never spans two). */
  within(index: number, length: number): boolean;
  /** The byte offset in the input that the character at `index` came from. */
  origin(index: number): number;
}

export type DecodeError = { readonly kind: "decode-budget-exceeded"; readonly limit: number };

/** Base64 runs of at least this many characters (line breaks excluded) are decoded: 8 bytes. */
const MIN_BASE64_CHARS = 11;
/** Hex runs of at least this many digits are decoded: 8 bytes. */
const MIN_HEX_DIGITS = 16;
const SEPARATOR = "\0";

/** How a segment's characters map back to its parent text. */
type Mapping =
  | { readonly kind: "lines"; readonly lines: readonly { joinedAt: number; textAt: number }[]; readonly shift: number }
  | { readonly kind: "hex"; readonly start: number }
  | { readonly kind: "table"; readonly offsets: Uint32Array };

type Emit = (layer: Layer, text: string, map: Mapping, recurse?: boolean) => void;

interface Source {
  readonly text: string;
  readonly layer: Layer | undefined;
  origin(index: number): number;
}

/** Index of the last entry of `starts` (ascending) that is at most `at`. */
function lastAtMost(count: number, startOf: (index: number) => number, at: number): number {
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (startOf(middle) <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}

class Merged {
  private readonly parts: string[] = [];
  private readonly starts: number[] = [];
  private readonly maps: Mapping[] = [];
  private length = 0;
  private readonly parent: Source;

  constructor(parent: Source) {
    this.parent = parent;
  }

  add(text: string, map: Mapping): void {
    this.starts.push(this.length);
    this.parts.push(text);
    this.maps.push(map);
    this.length += text.length + SEPARATOR.length;
  }

  view(depth: number, layer: Layer, printableSegments: number): View {
    const { starts, maps, parts, parent } = this;
    const segmentOf = (index: number): number => lastAtMost(starts.length, (i) => starts[i] ?? 0, index);
    return {
      text: parts.join(SEPARATOR),
      depth,
      layer,
      printableSegments,
      within: (index, length) => {
        const segment = segmentOf(index);
        return index + length <= (starts[segment] ?? 0) + (parts[segment]?.length ?? 0);
      },
      origin: (index) => {
        const segment = segmentOf(index);
        const map = maps[segment];
        return parent.origin(map === undefined ? 0 : mapIndex(map, index - (starts[segment] ?? 0)));
      },
    };
  }
}

function mapIndex(map: Mapping, at: number): number {
  switch (map.kind) {
    case "hex":
      return map.start + at * 2;
    case "table":
      return map.offsets[at] ?? map.offsets[0] ?? 0;
    case "lines": {
      const char = map.shift + Math.floor((at * 4) / 3);
      const line = map.lines[lastAtMost(map.lines.length, (i) => map.lines[i]?.joinedAt ?? 0, char)];
      return line === undefined ? 0 : line.textAt + (char - line.joinedAt);
    }
  }
}

/**
 * Every view of `input` down to `maxDepth` layers. Only printable segments are decoded again.
 * Fails, rather than stopping early, once the views hold more than `budget` bytes in all.
 */
export function decodeViews(input: string, maxDepth: number, budget: number): Result<readonly View[], DecodeError> {
  const views: View[] = [];
  let spent = 0;
  let frontier: Source[] = [{ text: input, layer: undefined, origin: (index) => index }];
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth += 1) {
    const next: Source[] = [];
    for (const parent of frontier) {
      const all = new Map<Layer, Merged>();
      const kept = new Map<Layer, Merged>();
      const counts = new Map<Layer, number>();
      const into = (groups: Map<Layer, Merged>, layer: Layer): Merged => {
        let merged = groups.get(layer);
        if (merged === undefined) {
          merged = new Merged(parent);
          groups.set(layer, merged);
        }
        return merged;
      };
      const emit: Emit = (found, text, map, recurse = true) => {
        spent += text.length;
        if (spent > budget) return;
        const layer = parent.layer ?? found;
        into(all, layer).add(text, map);
        if (isPrintable(text)) {
          if (recurse) into(kept, layer).add(text, map);
          counts.set(layer, (counts.get(layer) ?? 0) + 1);
        }
      };
      base64Runs(parent.text, emit);
      hexRuns(parent.text, emit);
      percentRuns(parent.text, emit);
      if (spent > budget) return err({ kind: "decode-budget-exceeded", limit: budget });
      for (const [layer, merged] of all) views.push(merged.view(depth, layer, counts.get(layer) ?? 0));
      for (const [layer, merged] of kept) {
        const view = merged.view(depth, layer, 0);
        next.push({ text: view.text, layer, origin: view.origin });
      }
    }
    frontier = next;
  }
  return ok(views);
}

function base64Runs(text: string, emit: Emit): void {
  for (let i = 0; i < text.length; ) {
    if (!isBase64Char(text.charCodeAt(i))) {
      i += 1;
      continue;
    }
    // One run: base64 characters, its lines joined across line breaks (and indentation).
    const lines: { joinedAt: number; textAt: number }[] = [];
    const pieces: string[] = [];
    let joinedLength = 0;
    for (;;) {
      const lineStart = i;
      while (i < text.length && isBase64Char(text.charCodeAt(i))) i += 1;
      lines.push({ joinedAt: joinedLength, textAt: lineStart });
      pieces.push(text.slice(lineStart, i));
      joinedLength += i - lineStart;
      let next = i;
      if (text.charCodeAt(next) === 0x0d) next += 1;
      if (text.charCodeAt(next) !== 0x0a) break;
      next += 1;
      while (text.charCodeAt(next) === 0x20 || text.charCodeAt(next) === 0x09) next += 1;
      if (!isBase64Char(text.charCodeAt(next))) break;
      i = next;
    }
    while (text.charCodeAt(i) === 0x3d) i += 1; // padding
    if (joinedLength < MIN_BASE64_CHARS) continue;
    decodeBase64(pieces.join(""), lines, emit);
    // An unrelated neighbour can make the joined bytes non-printable and stop recursion.
    if (pieces.length > 1) {
      for (const [index, piece] of pieces.entries()) {
        const line = lines[index];
        if (line && piece.length >= MIN_BASE64_CHARS) {
          decodeBase64(piece, [{ joinedAt: 0, textAt: line.textAt }], emit);
        }
      }
    }
  }
}

function decodeBase64(joined: string, lines: readonly { joinedAt: number; textAt: number }[], emit: Emit): void {
  const layer: Layer = joined.includes("-") || joined.includes("_") ? "base64url" : "base64";
  const standard = joined.replaceAll("-", "+").replaceAll("_", "/");
  // A value can start at any of the four character positions of a base64 group. A trailing
  // partial group still yields its whole bytes.
  for (let shift = 0; shift < 4 && standard.length - shift >= 4; shift += 1) {
    emit(layer, Buffer.from(standard.slice(shift), "base64").toString("latin1"), { kind: "lines", lines, shift });
  }
}

function hexRuns(text: string, emit: Emit): void {
  for (let i = 0; i < text.length; ) {
    if (!isHex(text.charCodeAt(i))) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < text.length && isHex(text.charCodeAt(i))) i += 1;
    for (const shift of [0, 1]) {
      const usable = i - start - shift - ((i - start - shift) % 2);
      if (usable < MIN_HEX_DIGITS) continue;
      const decoded = Buffer.from(text.slice(start + shift, start + shift + usable), "hex").toString("latin1");
      emit("hex", decoded, { kind: "hex", start: start + shift });
    }
  }
}

/**
 * Decode percent escapes and form spaces. Skip the unchanged view for plus-only runs.
 */
function percentRuns(text: string, emit: Emit): void {
  for (let i = 0; i < text.length; ) {
    if (!isUrlChar(text.charCodeAt(i))) {
      i += 1;
      continue;
    }
    const start = i;
    let escaped = false;
    let plus = false;
    while (i < text.length && isUrlChar(text.charCodeAt(i))) {
      const code = text.charCodeAt(i);
      if (code === 0x25 && isHex(text.charCodeAt(i + 1)) && isHex(text.charCodeAt(i + 2))) escaped = true;
      if (code === 0x2b) plus = true;
      i += 1;
    }
    if (!escaped && !plus) continue;
    for (const plusAsSpace of [false, true]) {
      if (plusAsSpace ? !plus : !escaped) continue;
      const bytes = Buffer.alloc(i - start);
      const offsets = new Uint32Array(i - start);
      let length = 0;
      for (let at = start; at < i; at += 1) {
        const code = text.charCodeAt(at);
        offsets[length] = at;
        if (code === 0x25 && at + 2 < i && isHex(text.charCodeAt(at + 1)) && isHex(text.charCodeAt(at + 2))) {
          bytes[length] = Number.parseInt(text.slice(at + 1, at + 3), 16);
          at += 2;
        } else {
          bytes[length] = plusAsSpace && code === 0x2b ? 0x20 : code;
        }
        length += 1;
      }
      // Replacing only pluses with spaces splits runs already searched at every alignment.
      // Keep that view for exact matches without charging the same nested runs twice.
      emit("url", bytes.toString("latin1", 0, length), { kind: "table", offsets: offsets.slice(0, length) }, escaped);
    }
  }
}

function isBase64Char(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    (code >= 0x30 && code <= 0x39) ||
    code === 0x2b ||
    code === 0x2f ||
    code === 0x2d ||
    code === 0x5f
  );
}

function isHex(code: number): boolean {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x46) || (code >= 0x61 && code <= 0x66);
}

function isUrlChar(code: number): boolean {
  // Anything but whitespace, controls (NUL separates segments), double quotes and backticks.
  return code > 0x20 && code !== 0x22 && code !== 0x60 && code !== 0x7f;
}

function isPrintable(text: string): boolean {
  let unprintable = 0;
  for (let i = 0; i < text.length; ) {
    const width = printableUtf8Width(text, i);
    if (width === 0) {
      unprintable += 1;
      if (unprintable * 10 > text.length) return false;
    }
    i += width || 1;
  }
  return text.length > 0;
}

// Count valid sequences in place. A stray byte must neither hide neighbouring text
// nor count as a printable replacement character.
function printableUtf8Width(text: string, at: number): number {
  const first = text.charCodeAt(at);
  if ((first >= 0x20 && first <= 0x7e) || first === 0x09 || first === 0x0a || first === 0x0d) return 1;
  if (first < 0xc2 || first > 0xf4) return 0;
  const second = text.charCodeAt(at + 1);
  if (!isContinuation(second)) return 0;
  if (first === 0xc2 && second < 0xa0) return 0; // C1 controls
  if (first < 0xe0) return 2;
  if (!isContinuation(text.charCodeAt(at + 2))) return 0;
  if (first === 0xe0 && second < 0xa0) return 0; // overlong
  if (first === 0xed && second >= 0xa0) return 0; // surrogate
  if (first < 0xf0) return 3;
  if (first === 0xf0 && second < 0x90) return 0; // overlong
  if (first === 0xf4 && second >= 0x90) return 0; // above U+10FFFF
  return isContinuation(text.charCodeAt(at + 3)) ? 4 : 0;
}

function isContinuation(code: number): boolean {
  return code >= 0x80 && code <= 0xbf;
}
