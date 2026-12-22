// Canonical JSON (RFC 8785) and the spelling rules applied before it. Pure: no I/O and no
// node:crypto, so any zone may import it. Hashing lives in digest.ts.

import type { Instant } from "@acharapakha/factory-kernel";
import canonicalize from "canonicalize";
import { INSTANT_PATTERN } from "./formats.ts";

/** A JSON value. Absent optional fields are left out, never `undefined` or `null`. */
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * Refuses what plain JSON cannot carry instead of letting the serializer guess: `undefined`
 * (would hash as absent), non-finite numbers, lone surrogates, and objects that are not plain
 * data (a `Date` or a class instance would serialize through `toJSON` or lose fields).
 */
function assertJson(value: unknown, path: string, open: Set<object>): void {
  switch (typeof value) {
    case "boolean":
      return;
    case "string":
      if (!value.isWellFormed()) throw new TypeError(`${path} has a lone surrogate, which has no UTF-8 form`);
      return;
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`${path} is ${value}, not a JSON number`);
      return;
    case "object": {
      if (value === null) return;
      if (open.has(value)) throw new TypeError(`${path} refers back to an enclosing value`);
      const proto: unknown = Object.getPrototypeOf(value);
      if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) {
        throw new TypeError(`${path} is not a plain object or array`);
      }
      open.add(value);
      if (Array.isArray(value)) {
        for (const [i, item] of value.entries()) assertJson(item, `${path}[${i}]`, open);
      } else for (const [key, item] of Object.entries(value)) assertJson(item, `${path}.${key}`, open);
      open.delete(value);
      return;
    }
    default:
      throw new TypeError(`${path} is ${typeof value}, not a JSON value`);
  }
}

/** The RFC 8785 canonical form of a JSON value. Throws on anything that is not plain JSON. */
export function canonicalJson(value: JsonValue): string {
  assertJson(value, "$", new Set());
  const text = canonicalize(value);
  if (text === undefined) throw new TypeError("$ has no JSON form");
  return text;
}

/**
 * An `x-factory-set` array in digest order: sorted by each element's canonical form, in UTF-16
 * code-unit order. A duplicate element is refused, since a set schema has `uniqueItems`.
 */
export function sortSet<T extends JsonValue>(items: readonly T[]): T[] {
  const keyed = items.map((item) => ({ key: canonicalJson(item), item }));
  keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  keyed.forEach((entry, i) => {
    if (i > 0 && keyed[i - 1]?.key === entry.key) throw new TypeError(`set has a duplicate element ${entry.key}`);
  });
  return keyed.map((entry) => entry.item);
}

/** The one wire spelling of an instant (`2026-01-02T03:04:05.006Z`). Throws outside years 0000–9999. */
export function canonicalInstant(instant: Instant): string {
  if (!Number.isSafeInteger(instant)) throw new RangeError(`instant ${instant} is not whole milliseconds`);
  const date = new Date(instant);
  const text = Number.isNaN(date.getTime()) ? "" : date.toISOString();
  if (!INSTANT_PATTERN.test(text)) throw new RangeError(`instant ${instant} is outside years 0000–9999`);
  return text;
}
