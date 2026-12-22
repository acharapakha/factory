// Canonical JSON (RFC 8785) and the spelling rules applied before it. Pure: no I/O and no
// node:crypto, so any zone may import it. Hashing lives in digest.ts.

import type { Instant } from "@acharapakha/factory-contracts/kernel";
import canonicalize from "canonicalize";
import { INSTANT_PATTERN } from "./formats.ts";

/** A JSON value. Absent optional fields are left out, never `undefined` or `null`. */
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * A plain-data copy of a JSON value, so that what is checked and what is hashed are the same
 * bytes. Refuses what plain JSON cannot carry instead of letting the serializer guess:
 * `undefined` (would hash as absent), non-finite numbers, lone surrogates, non-plain objects (a
 * `Date`, a class instance), and anything that can make serialization differ from the visible
 * data: accessors, non-enumerable or symbol-keyed properties, array holes and extra array keys.
 */
export function plainJson(value: unknown, path = "$", open: Set<object> = new Set()): JsonValue {
  switch (typeof value) {
    case "boolean":
      return value;
    case "string":
      if (!value.isWellFormed()) throw new TypeError(`${path} has a lone surrogate, which has no UTF-8 form`);
      return value;
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`${path} is ${value}, not a JSON number`);
      return value;
    case "object": {
      if (value === null) return null;
      if (open.has(value)) throw new TypeError(`${path} refers back to an enclosing value`);
      const isArray = Array.isArray(value);
      const length = Array.isArray(value) ? value.length : 0;
      const proto: unknown = Object.getPrototypeOf(value);
      if (isArray ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
        throw new TypeError(`${path} is not a plain object or array`);
      }
      const keys = Reflect.ownKeys(value).filter((key) => !(isArray && key === "length"));
      open.add(value);
      const entries = keys.map((key, i): [string, JsonValue] => {
        if (typeof key === "symbol") throw new TypeError(`${path} has a symbol-keyed property`);
        if (isArray && key !== String(i)) throw new TypeError(`${path} has a hole or a non-index key "${key}"`);
        const at = isArray ? `${path}[${key}]` : `${path}.${key}`;
        const d = Object.getOwnPropertyDescriptor(value, key);
        if (d === undefined || !("value" in d)) throw new TypeError(`${at} is an accessor, not data`);
        if (!d.enumerable) throw new TypeError(`${at} is a hidden (non-enumerable) property`);
        return [key, plainJson(d.value, at, open)];
      });
      open.delete(value);
      if (isArray && entries.length !== length) throw new TypeError(`${path} has holes`);
      return isArray ? entries.map(([, item]) => item) : Object.fromEntries(entries);
    }
    default:
      throw new TypeError(`${path} is ${typeof value}, not a JSON value`);
  }
}

/** The RFC 8785 canonical form of a JSON value. Throws on anything that is not plain JSON. */
export function canonicalJson(value: JsonValue): string {
  const text = canonicalize(plainJson(value));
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
