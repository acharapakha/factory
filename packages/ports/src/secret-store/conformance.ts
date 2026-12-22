// The secret-store conformance suite. A connector's test file calls `secretStoreConformance`
// with a factory for a fresh, empty store; every case goes through the port and nothing else.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { inspect } from "node:util";
import type { Secret, SecretStore, SecretStoreError, SecretStoreResult } from "./index.ts";

/** A fresh, empty store, and how to dispose of whatever backs it. */
export interface ConformanceStore {
  readonly store: SecretStore;
  readonly dispose: () => Promise<void>;
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A value no connector would print by accident: unique, and easy to search for. */
const CANARY = "conformance-canary-7f3a9c1e5b";

function value<T>(result: SecretStoreResult<T>): T {
  if (!result.ok) assert.fail(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure<T>(result: SecretStoreResult<T>): SecretStoreError {
  if (result.ok) assert.fail("expected a failure, got success");
  return result.error;
}

/** Every rendering a log line, an error message or a serialiser could make of `thing`. */
function renderings(thing: unknown): string[] {
  return [
    String(thing),
    `${thing}`,
    JSON.stringify(thing) ?? "",
    JSON.stringify({ thing }),
    inspect(thing),
    inspect(thing, { showHidden: true, depth: Number.POSITIVE_INFINITY, getters: true }),
    inspect({ nested: [thing] }, { depth: Number.POSITIVE_INFINITY }),
  ];
}

/** Runs `body` while recording everything written to stdout, stderr and the console (console calls are recorded, not printed). */
async function captureOutput(body: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const record = (chunk: unknown): void => {
    chunks.push(chunk instanceof Uint8Array ? Buffer.from(chunk).toString("utf8") : String(chunk));
  };
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  const methods = ["log", "info", "warn", "error", "debug", "trace"] as const;
  const saved = methods.map((name) => console[name]);
  // Recorded and passed on: the test runner itself reports through stdout.
  process.stdout.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return stdout.call(process.stdout, chunk);
  };
  process.stderr.write = (chunk: Uint8Array | string): boolean => {
    record(chunk);
    return stderr.call(process.stderr, chunk);
  };
  for (const name of methods)
    console[name] = (...args: unknown[]): void => {
      for (const arg of args) record(inspect(arg));
    };
  try {
    await body();
  } finally {
    process.stdout.write = stdout;
    process.stderr.write = stderr;
    methods.forEach((name, index) => {
      const method = saved[index];
      if (method !== undefined) console[name] = method;
    });
  }
  return chunks.join("");
}

/** Registers the suite under `label`. `open` makes a fresh, empty store for each case. */
export function secretStoreConformance(label: string, open: () => Promise<ConformanceStore>): void {
  describe(`secret-store conformance: ${label}`, () => {
    let opened: ConformanceStore[] = [];
    const fresh = async (): Promise<SecretStore> => {
      const store = await open();
      opened.push(store);
      return store.store;
    };
    afterEach(async () => {
      for (const store of opened) await store.dispose();
      opened = [];
    });

    // Why: the port's core promise; a caller gets back exactly the bytes it stored, string or binary.
    test("get returns exactly what put stored", async () => {
      const store = await fresh();
      const bytes = Uint8Array.from([0, 1, 2, 255, 10, 13]);
      value(await store.put("provider/x/binary", bytes));
      value(await store.put("totp-seed", "héllo wörld"));
      assert.deepEqual(value(await store.get("provider/x/binary")).reveal(), bytes);
      assert.equal(value(await store.get("totp-seed")).revealText(), "héllo wörld");
    });

    // Why: put replaces; a rotated credential must not leave the old value readable.
    test("put replaces an earlier value", async () => {
      const store = await fresh();
      value(await store.put("token", "old-value-that-is-longer"));
      value(await store.put("token", "new"));
      assert.equal(value(await store.get("token")).revealText(), "new");
    });

    // Why: a missing secret is a typed answer the caller can act on, not a crash or an empty value.
    test("get of an unknown name fails as not_found", async () => {
      const store = await fresh();
      assert.deepEqual(failure(await store.get("nothing/here")), { kind: "not_found", name: "nothing/here" });
    });

    // Why: list is how callers enumerate credentials; it must hold names and nothing that is a value.
    test("list returns every stored name, sorted, and no value", async () => {
      const store = await fresh();
      assert.deepEqual(value(await store.list()), []);
      value(await store.put("b", CANARY));
      value(await store.put("a/two", CANARY));
      value(await store.put("a/one", CANARY));
      const names = value(await store.list());
      assert.deepEqual(names, ["a/one", "a/two", "b"]);
      for (const rendering of renderings(names)) assert.ok(!rendering.includes(CANARY));
    });

    // Why: a name is a path inside the store; one that escapes it, or hides, must never be used.
    test("a name outside the grammar is refused before any read or write", async () => {
      const store = await fresh();
      for (const name of ["", "/abs", "../up", "a/../b", "a//b", ".hidden", "a/.hidden", "a/", "Upper", "a b"]) {
        assert.deepEqual(failure(await store.get(name)), { kind: "invalid_name", name }, `get ${name}`);
        assert.deepEqual(failure(await store.put(name, CANARY)), { kind: "invalid_name", name }, `put ${name}`);
      }
      assert.deepEqual(value(await store.list()), []);
    });

    // Why: two writers racing (a refresh and a re-enrol) must leave one whole value, never a mix or a stray name.
    test("concurrent puts end with exactly one complete value", async () => {
      const store = await fresh();
      const size = 256 * 1024;
      const candidates = Array.from({ length: 8 }, (_, index) => new Uint8Array(size).fill(index + 1));
      // A nested name whose folders do not exist yet: their creation races too.
      const results = await Promise.all(candidates.map((candidate) => store.put("race/a/b", candidate)));
      for (const result of results) value(result);
      const stored = value(await store.get("race/a/b")).reveal();
      assert.equal(stored.length, size);
      const first = stored[0];
      assert.ok(first !== undefined && first >= 1 && first <= candidates.length);
      assert.ok(
        stored.every((byte) => byte === first),
        "the stored value mixes writers",
      );
      assert.deepEqual(value(await store.list()), ["race/a/b"]);
    });

    // Why: a reader racing a writer (the proxy reading a token while it is refreshed) must get a whole value, old or new.
    test("a get during a put sees the old value or the new one, never part of either", async () => {
      const store = await fresh();
      const size = 1024 * 1024;
      const older = new Uint8Array(size).fill(1);
      const newer = new Uint8Array(size).fill(2);
      value(await store.put("token", older));
      let writing = true;
      const writer = (async () => {
        for (let round = 0; round < 10; round += 1) value(await store.put("token", round % 2 === 0 ? newer : older));
        writing = false;
      })();
      const seen: number[] = [];
      while (writing) {
        const read = value(await store.get("token")).reveal();
        assert.equal(read.length, size, "a get saw a partial value");
        const first = read[0];
        assert.ok((first === 1 || first === 2) && read.every((byte) => byte === first), "a get saw a mixed value");
        seen.push(first);
      }
      await writer;
      assert.ok(seen.length > 0);
    });

    // Why: a secret that reaches a log line, an error or a serialised object must show a placeholder, not the value.
    test("a secret never renders its value", async () => {
      const store = await fresh();
      value(await store.put("canary", CANARY));
      const secret: Secret = value(await store.get("canary"));
      for (const rendering of renderings(secret)) assert.ok(!rendering.includes(CANARY), rendering);
      for (const rendering of renderings(new Error("wrapped", { cause: secret })))
        assert.ok(!rendering.includes(CANARY), rendering);
    });

    // Why: logs leave the process; no operation, failed or not, may write a value to them or into an error.
    test("no operation writes a value to the output or into an error", async () => {
      const store = await fresh();
      const seen: unknown[] = [];
      const output = await captureOutput(async () => {
        seen.push(await store.put("canary", CANARY));
        seen.push(await store.put("canary", encode(CANARY)));
        seen.push(await store.get("canary"));
        seen.push(await store.list());
        seen.push(await store.put("../escape", CANARY));
        seen.push(await store.get("missing"));
      });
      assert.ok(!output.includes(CANARY), "the output holds the value");
      for (const rendering of seen.flatMap(renderings)) assert.ok(!rendering.includes(CANARY), rendering);
    });
  });
}
