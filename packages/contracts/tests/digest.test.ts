// Black-box tests of the "./digest" entry against the shared vectors in fixtures/digest.
// Expected strings and digests in the fixtures come from the RFC text and from an independent
// reference implementation, never from this package.

import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { validateDigest, validatePackManifest, validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import {
  type CommandReceiptKey,
  canonicalInstant,
  canonicalJson,
  commandKey,
  digest,
  digestBytes,
  EVIDENCE_NAMESPACE,
  type EvidenceKey,
  type EvidenceKeyInput,
  effectiveWorkDefinitionDigest,
  evidenceKey,
  InvalidEvidenceKey,
  InvalidReceiptKey,
  type JsonValue,
  packContentDigest,
  sortSet,
} from "@acharapakha/factory-contracts/digest";
import type { Instant } from "@acharapakha/factory-contracts/kernel";

const FIXTURES = resolve(import.meta.dirname, "..", "fixtures", "digest");

type Expect = { readonly canonical: string; readonly digest?: string } | { readonly rejected: true };

function readJson(path: string): JsonValue {
  const parsed: JsonValue = JSON.parse(readFileSync(path, "utf8"));
  return parsed;
}

type JsonObject = { readonly [key: string]: JsonValue };

function isObject(value: JsonValue): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: JsonValue, key: string): JsonValue {
  if (!isObject(value)) throw new Error(`not an object at ${key}`);
  const found = value[key];
  if (found === undefined) throw new Error(`missing ${key}`);
  return found;
}

function text(value: JsonValue): string {
  if (typeof value !== "string") throw new Error("not a string");
  return value;
}

function expectOf(vector: JsonValue): Expect {
  const e = field(vector, "expect");
  if (isObject(e) && e.rejected === true) return { rejected: true };
  const d = isObject(e) ? e.digest : undefined;
  return d === undefined
    ? { canonical: text(field(e, "canonical")) }
    : { canonical: text(field(e, "canonical")), digest: text(d) };
}

function float64(hex: string): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt(`0x${hex}`));
  return view.getFloat64(0);
}

function contentVector() {
  const v = readJson(join(FIXTURES, "packs/v01-content.json"));
  const input = field(v, "input");
  const manifest = field(input, "manifest");
  const files = field(input, "files");
  if (!(validatePackManifest(manifest) && Array.isArray(files))) expect.unreachable();
  const entries = files.map((item: JsonValue) => {
    const value = field(item, "value");
    if (!validateWorkTypePackEntry(value)) expect.unreachable();
    return { path: text(field(item, "path")), value };
  });
  return { manifest, entries, expected: field(field(v, "expect"), "digest") };
}

describe("digest", () => {
  // Why: the canonical form is the RFC 8785 one; a serializer that keeps source spelling or key
  // order would give a peer in another language a different digest for the same value.
  it("RFC 8785 section 3.2.2 sample canonicalizes to the RFC's output", () => {
    const sample = readJson(join(FIXTURES, "rfc8785", "sample.json"));
    const input: JsonValue = JSON.parse(text(field(sample, "inputText")));
    expect(canonicalJson(input)).toBe(text(field(field(sample, "expect"), "canonical")));
  });

  // Why: numbers are where serializers differ most; NaN and Infinity have no JSON form and must be
  // refused, not written as null.
  it("RFC 8785 Appendix B number vectors serialize as the RFC lists, and NaN and Infinity are refused", () => {
    const vectors = field(readJson(join(FIXTURES, "rfc8785", "numbers.json")), "vectors");
    if (!(Array.isArray(vectors) && vectors.length === 26)) expect.unreachable();
    for (const v of vectors) {
      const n = float64(text(field(v, "ieee754")));
      const e = expectOf(v);
      if ("rejected" in e) expect(() => canonicalJson(n)).toThrow(/not a JSON number/);
      else expect(canonicalJson(n)).toBe(e.canonical);
    }
  });

  // Why: digests are "sha256:" plus lowercase hex over the bytes; a different encoding or case
  // would never compare equal to a stored digest.
  it("digestBytes is sha256: and lowercase hex over the raw bytes", () => {
    expect(digestBytes(new TextEncoder().encode("abc"))).toBe(
      "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  // Why: absent and null are different values (absent optional fields are omitted, never null); a
  // leaked `undefined` would be dropped silently and hash as absent, so it is refused instead.
  it("absent and null give the expected, different digests, and undefined is refused", () => {
    const digests = readdirSync(join(FIXTURES, "absent-null"))
      .sort()
      .map((name) => {
        const v = readJson(join(FIXTURES, "absent-null", name));
        const e = expectOf(v);
        if ("rejected" in e) expect.unreachable();
        const input = field(v, "input");
        expect(canonicalJson(input)).toBe(e.canonical);
        expect<unknown>(digest(input)).toBe(e.digest);
        return e.digest;
      });
    if (digests.length !== 2) expect.unreachable();
    expect(digests[0]).not.toBe(digests[1]);

    const leaked: { readonly id: string; readonly revision?: string } = JSON.parse('{"id":"x-1"}');
    const withUndefined = { ...leaked, revision: undefined };
    // @ts-expect-error: undefined is not a JSON value; the runtime check matters for untyped callers.
    expect(() => digest(withUndefined)).toThrow(/\$\.revision is undefined/);
  });

  // Why: an x-factory-set carries no order, so two producers listing the same members differently
  // must get one digest; elements are ordered by canonical form, not by how they were written.
  it("set-order vectors: sortSet then digest gives the expected digest whatever the source order", () => {
    const digests = readdirSync(join(FIXTURES, "set-order"))
      .sort()
      .map((name) => {
        const v = readJson(join(FIXTURES, "set-order", name));
        const input = field(v, "input");
        if (!Array.isArray(input)) expect.unreachable();
        const e = expectOf(v);
        if ("rejected" in e) expect.unreachable();
        const sorted = sortSet(input);
        expect(canonicalJson(sorted)).toBe(e.canonical);
        expect<unknown>(digest(sorted)).toBe(e.digest);
        return e.digest;
      });
    expect(digests.slice(0, 2)).toStrictEqual([digests[0], digests[0]]);
    expect(() => sortSet(["a", "b", "a"])).toThrow(/duplicate element "a"/);
  });

  // Why: one instant must have one wire spelling, or the same moment hashes two ways; a value the
  // spelling cannot carry is refused rather than written in an expanded-year or truncated form.
  it("canonicalInstant spells an instant as toISOString does, and refuses what has no such spelling", () => {
    const at = (ms: number): Instant => JSON.parse(String(ms));
    expect(canonicalInstant(at(1767323045006))).toBe("2026-01-02T03:04:05.006Z");
    expect(canonicalInstant(at(-62167219200000))).toBe("0000-01-01T00:00:00.000Z");
    expect(() => canonicalInstant(at(253402300800000))).toThrow(/outside years 0000–9999/);
    expect(() => canonicalInstant(at(1.5))).toThrow(/not whole milliseconds/);
  });

  // Why: RFC 8785 sorts keys by UTF-16 code units; a port that sorts by code point would put
  // U+E000 before an emoji and get a different digest for the same object.
  it("key-order vector: keys sort by UTF-16 code units, not code points", () => {
    const v = readJson(join(FIXTURES, "key-order", "v01-utf16-order.json"));
    const e = expectOf(v);
    if ("rejected" in e) expect.unreachable();
    expect(canonicalJson(field(v, "input"))).toBe(e.canonical);
    expect<unknown>(digest(field(v, "input"))).toBe(e.digest);
  });

  // Why: what is hashed must be exactly the plain data a reader sees; a toJSON hook, an accessor or
  // a hidden property lets the hashed bytes differ from the value that was checked or stored.
  it("values with serialization hooks, accessors or hidden properties are refused", () => {
    const withHook = { a: 1 };
    Object.defineProperty(withHook, "toJSON", { value: () => ({ a: 2 }), enumerable: false });
    const withGetter = Object.defineProperty({}, "a", { get: () => 1, enumerable: true });
    const withHidden = Object.defineProperty({ a: 1 }, "b", { value: 2, enumerable: false });
    for (const [name, value] of [
      ["hook", withHook],
      ["getter", withGetter],
      ["hidden", withHidden],
    ] as const) {
      expect(() => canonicalJson({ nested: [value] }), name).toThrow(/\$\.nested\[0\]/);
    }
  });

  // Why: commandKey is the outbox dedupe key and the Update ID of an accepted command; it must cover the
  // whole receipt key (instance, project, principal scope, command, and project versus machine namespace),
  // or two principals' commands with one commandId would collapse into one delivery. Expected keys come from
  // Python's uuid.uuid5, an independent implementation.
  it("commandKey matches the command-key vectors and refuses a partial or foreign key", () => {
    type KeyVector = { readonly input: CommandReceiptKey } & (
      | { readonly canonical: string; readonly commandKey: string }
      | { readonly rejected: true }
    );
    const dir = join(FIXTURES, "command-key");
    const files = readdirSync(dir).sort();
    if (files.length !== 11) expect.unreachable();
    const keys = new Set<string>();
    for (const file of files) {
      const vector: KeyVector = JSON.parse(readFileSync(join(dir, file), "utf8"));
      if ("rejected" in vector) {
        expect(() => commandKey(vector.input), file).toThrow(InvalidReceiptKey);
        continue;
      }
      expect(canonicalJson(field(readJson(join(dir, file)), "input")), file).toBe(vector.canonical);
      expect(commandKey(vector.input), file).toBe(vector.commandKey);
      keys.add(vector.commandKey);
    }
    expect(keys.size, "v01 and v05 share a key; every other vector has its own").toBe(7);
  });

  // Why: evidenceKey allocates the durable evidenceId and comparison digest for record_evidence before any
  // database read; retries with a later clock, a new attempt/generation after resume, or joined labels must
  // get the exact same evidenceId and digest, while changed words without clientCallId get a new identity and
  // changed words under a reused clientCallId keep evidenceId with a different digest so conflicts are caught.
  it("evidenceKey matches the frozen evidence-key vectors, ignores clock/attempt/labels, and rejects invalid inputs", () => {
    type EvidenceVector = {
      readonly description: string;
      readonly input: EvidenceKeyInput;
    } & (
      | {
          readonly keyCanonical: string;
          readonly digestCanonical: string;
          readonly evidenceId: string;
          readonly digest: string;
        }
      | { readonly rejected: true }
    );

    if (EVIDENCE_NAMESPACE !== "e5341b66-3dd0-5e09-9283-35a764db7134") expect.unreachable();

    const dir = join(FIXTURES, "evidence-key");
    const files = readdirSync(dir).sort();
    if (files.length !== 12) expect.unreachable();

    const results = new Map<string, EvidenceKey>();
    for (const file of files) {
      const vector: EvidenceVector = JSON.parse(readFileSync(join(dir, file), "utf8"));
      if ("rejected" in vector) {
        expect(() => evidenceKey(vector.input), file).toThrow(InvalidEvidenceKey);
        continue;
      }
      const got = evidenceKey(vector.input);
      expect(got.evidenceId, `${file}: evidenceId`).toBe(vector.evidenceId);
      expect<unknown>(got.digest, `${file}: digest`).toBe(vector.digest);
      results.set(file, got);
    }

    const base = results.get("v01-content-key.json");
    if (!(base !== undefined)) expect.unreachable();
    for (const same of [
      "v02-changed-clock.json",
      "v03-changed-attempt.json",
      "v04-changed-labels.json",
      "v05-key-order-minimal.json",
    ]) {
      expect(results.get(same), same).toStrictEqual(base);
    }
    const changedWords = results.get("v06-changed-words.json");
    if (!(changedWords !== undefined)) expect.unreachable();
    expect(changedWords.evidenceId).not.toBe(base.evidenceId);
    expect(changedWords.digest).not.toBe(base.digest);

    const clientCall = results.get("v07-client-call-id.json");
    const clientConflict = results.get("v08-client-call-id-conflict.json");
    if (!(clientCall !== undefined && clientConflict !== undefined)) expect.unreachable();
    expect(clientConflict.evidenceId).toBe(clientCall.evidenceId);
    expect(clientConflict.digest).not.toBe(clientCall.digest);

    const v01: EvidenceVector = JSON.parse(readFileSync(join(dir, "v01-content-key.json"), "utf8"));
    const withExtra = { ...v01.input, extraField: "unexpected" };
    expect(() => evidenceKey(withExtra)).toThrow(InvalidEvidenceKey);
    expect(() =>
      evidenceKey({
        ...v01.input,
        labels: { untrusted: false, sensitive: true, uSources: [], sSources: [] },
      }),
    ).toThrow(InvalidEvidenceKey);
  });

  // Why: filesystem enumeration and set order must not change the digest shared by pack authors.
  it("pack content hashes the manifest and parsed files in path order", () => {
    const { manifest, entries, expected } = contentVector();
    expect<unknown>(packContentDigest(manifest, entries)).toBe(expected);
    manifest.contents.workTypes.reverse();
    expect<unknown>(packContentDigest(manifest, entries)).toBe(expected);
    for (const { value } of entries) value.defaultBudget.warnPercent.reverse();
    expect<unknown>(packContentDigest(manifest, entries)).toBe(expected);
    expect(() => packContentDigest(manifest, [...entries, ...entries])).toThrow();
    expect(() => packContentDigest(manifest, entries.slice(1))).toThrow();
  });

  // Why: Including the manifest would make its digest depend on itself.
  it("pack.yaml cannot be one of its own files", () => {
    const { manifest, entries } = contentVector();
    const first = entries[0];
    if (!first) expect.unreachable();
    first.path = "pack.yaml";
    manifest.contents.workTypes[0] = first.path;
    expect(() => packContentDigest(manifest, entries)).toThrow(/invalid pack file list/);
  });

  // Why: changing either archive or a resolved override must invalidate an admission record.
  it("the effective digest binds both archive pins and the entire effective entry", () => {
    const v = readJson(join(FIXTURES, "packs/v01-effective.json"));
    const input = field(v, "input");
    const packArchiveDigest = field(input, "packArchiveDigest");
    const corePackArchiveDigest = field(input, "corePackArchiveDigest");
    const effectiveEntry: unknown = field(input, "effectiveEntry");
    if (
      !(
        validateDigest(packArchiveDigest) &&
        validateDigest(corePackArchiveDigest) &&
        validateWorkTypePackEntry(effectiveEntry)
      )
    )
      expect.unreachable();
    const record = { packArchiveDigest, corePackArchiveDigest, effectiveEntry };
    const expected = field(field(v, "expect"), "digest");
    expect<unknown>(effectiveWorkDefinitionDigest(record)).toBe(expected);
    effectiveEntry.defaultBudget.warnPercent.reverse();
    expect<unknown>(effectiveWorkDefinitionDigest(record)).toBe(expected);
    expect(effectiveEntry.defaultBudget.warnPercent).toStrictEqual([200, 100, 50]);
    const chain = ["a", "b"];
    const bound = { ...effectiveEntry, settingsDefaults: { "project.bindings.{role}": { lead: { chain } } } };
    const ordered = effectiveWorkDefinitionDigest({ ...record, effectiveEntry: bound });
    chain.reverse();
    expect(effectiveWorkDefinitionDigest({ ...record, effectiveEntry: bound })).not.toBe(ordered);
    expect(effectiveWorkDefinitionDigest({ ...record, packArchiveDigest: corePackArchiveDigest })).not.toBe(expected);
    expect(effectiveWorkDefinitionDigest({ ...record, corePackArchiveDigest: packArchiveDigest })).not.toBe(expected);
    expect(
      effectiveWorkDefinitionDigest({ ...record, effectiveEntry: { ...effectiveEntry, mergePolicy: "human_only" } }),
    ).not.toBe(expected);
    expect(() => effectiveWorkDefinitionDigest({ ...record, packArchiveDigest: "sha256:bad" })).toThrow();
    expect(() =>
      effectiveWorkDefinitionDigest({ ...record, effectiveEntry: { ...effectiveEntry, stageBindings: [] } }),
    ).toThrow();
  });
});
