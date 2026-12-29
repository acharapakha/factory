// The secret-store conformance suite. A connector's test file calls `secretStoreConformance`
// with a factory for a fresh, empty store; every case goes through the port and nothing else.
// Dev-only: it registers node:test cases, so it runs only inside a test process.

import { afterEach, describe, expect, test } from "bun:test";
import { inspect } from "node:util";
import {
  SECRET_PLACEHOLDER,
  type Secret,
  type SecretStore,
  type SecretStoreError,
  type SecretStoreResult,
} from "./index.ts";

/** A fresh, empty store, and how to dispose of whatever backs it. */
export interface ConformanceStore {
  readonly store: SecretStore;
  readonly dispose: () => Promise<void>;
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A value no connector would print by accident: unique, and easy to search for. */
const CANARY = "conformance-canary-7f3a9c1e5b";
/** A binary value, not valid UTF-8, so it can only leak as bytes, hex or base64. */
const BINARY = Uint8Array.from([
  0xde, 0xad, 0xbe, 0xef, 0x00, 0xff, 0x13, 0x37, 0x42, 0x99, 0x01, 0x80, 0x7f, 0xc3, 0x28,
]);

/** Every form in which `bytes` could appear in text: as text, hex, base64 and a list of numbers. */
function forms(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes);
  const numbers = [...bytes].map(String);
  return [
    buffer.toString("utf8"),
    buffer.toString("hex"),
    buffer.toString("hex").toUpperCase(),
    buffer.toString("base64"),
    buffer.toString("base64url"),
    numbers.join(", "),
    numbers.join(","),
  ];
}
const LEAKS = [...forms(encode(CANARY)), ...forms(BINARY)].filter((form) => form.length >= 8);

/** Fails when `text` holds either canary in any of its forms. */
function assertNoLeak(text: string, what: string): void {
  const leak = LEAKS.find((form) => text.includes(form));
  expect(leak, `${what} holds a value: ${text.slice(0, 200)}`).toBe(undefined);
}

function value<T>(result: SecretStoreResult<T>): T {
  if (!result.ok) expect.unreachable(`expected success, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function failure<T>(result: SecretStoreResult<T>): SecretStoreError {
  if (result.ok) expect.unreachable("expected a failure, got success");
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
      expect(value(await store.get("provider/x/binary")).reveal()).toStrictEqual(bytes);
      expect(value(await store.get("totp-seed")).revealText()).toBe("héllo wörld");
    });

    // Why: put replaces; a rotated credential must not leave the old value readable.
    test("put replaces an earlier value", async () => {
      const store = await fresh();
      value(await store.put("token", "old-value-that-is-longer"));
      value(await store.put("token", "new"));
      expect(value(await store.get("token")).revealText()).toBe("new");
    });

    // Why: a missing secret is a typed answer the caller can act on, not a crash or an empty value.
    test("get of an unknown name fails as not_found", async () => {
      const store = await fresh();
      expect(failure(await store.get("nothing/here"))).toStrictEqual({ kind: "not_found", name: "nothing/here" });
    });

    // Why: list is how callers enumerate credentials; it must hold names and nothing that is a value.
    test("list returns every stored name, sorted, and no value", async () => {
      const store = await fresh();
      expect(value(await store.list())).toStrictEqual([]);
      value(await store.put("b", CANARY));
      value(await store.put("a/two", CANARY));
      value(await store.put("a/one", CANARY));
      const names = value(await store.list());
      expect(names).toStrictEqual(["a/one", "a/two", "b"]);
      for (const rendering of renderings(names)) assertNoLeak(rendering, "a rendering of list()");
    });

    // Why: a name is a path inside the store; one that escapes it, or hides, must never be used.
    test("a name outside the grammar is refused before any read or write", async () => {
      const store = await fresh();
      const long = "x".repeat(129);
      const names = ["", "/abs", "../up", "a/../b", "a//b", ".hidden", "a/.hidden", "a/", "Upper", "a b"];
      for (const name of [...names, "a\0b", "a\\b", "a\\..\\b", long, `ok/${long}`, "a\nb"]) {
        expect(failure(await store.get(name)), `get ${name}`).toStrictEqual({ kind: "invalid_name", name });
        expect(failure(await store.put(name, CANARY)), `put ${name}`).toStrictEqual({ kind: "invalid_name", name });
      }
      expect(value(await store.list())).toStrictEqual([]);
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
      if (stored.length !== size) expect.unreachable();
      const first = stored[0];
      if (!(first !== undefined && first >= 1 && first <= candidates.length)) expect.unreachable();
      if (!stored.every((byte) => byte === first)) expect.unreachable("the stored value mixes writers");
      expect(value(await store.list())).toStrictEqual(["race/a/b"]);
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
        expect(read.length, "a get saw a partial value").toBe(size);
        const first = read[0];
        if (!((first === 1 || first === 2) && read.every((byte) => byte === first)))
          expect.unreachable("a get saw a mixed value");
        seen.push(first);
      }
      await writer;
      if (!(seen.length > 0)) expect.unreachable();
    });

    // Why: a secret that reaches a log line, an error or a serialised object must show the placeholder, not the value.
    test("a secret renders as exactly the placeholder, text or binary", async () => {
      const store = await fresh();
      value(await store.put("canary", CANARY));
      value(await store.put("binary", BINARY));
      for (const name of ["canary", "binary"]) {
        const secret: Secret = value(await store.get(name));
        expect(String(secret)).toBe(SECRET_PLACEHOLDER);
        if (`${secret}` !== SECRET_PLACEHOLDER) expect.unreachable();
        expect(JSON.stringify(secret)).toBe(JSON.stringify(SECRET_PLACEHOLDER));
        expect(inspect(secret)).toBe(SECRET_PLACEHOLDER);
        for (const rendering of [...renderings(secret), ...renderings(new Error("wrapped", { cause: secret }))])
          assertNoLeak(rendering, `a rendering of ${name}`);
      }
    });

    // Why: callers and registries read what a connector declares; every secret-store connector puts atomically.
    test("capabilities name the port and atomic put", async () => {
      const store = await fresh();
      const capabilities = store.capabilities();
      if (capabilities.port !== "secret-store") expect.unreachable();
      if (capabilities.atomicPut !== true) expect.unreachable();
      expect(capabilities.connector).toMatch(/^[a-z][a-z0-9-]*$/);
    });

    // Why: health is how the factory learns, before a run, that the store can serve; a fresh store can.
    test("a fresh store is healthy", async () => {
      const store = await fresh();
      expect(await store.health()).toStrictEqual({ status: "ok" });
    });

    // Why: logs leave the process; no operation, failed or not, may write a value to them or into an error.
    test("no operation writes a value to the output or into an error", async () => {
      const store = await fresh();
      const seen: unknown[] = [];
      const output = await captureOutput(async () => {
        seen.push(await store.put("canary", CANARY));
        seen.push(await store.put("canary", encode(CANARY)));
        seen.push(await store.get("canary"));
        seen.push(await store.put("binary", BINARY));
        seen.push(await store.get("binary"));
        seen.push(await store.list());
        seen.push(await store.health());
        seen.push(await store.put("../escape", CANARY));
        seen.push(await store.get("missing"));
      });
      assertNoLeak(output, "the output");
      for (const rendering of seen.flatMap(renderings)) assertNoLeak(rendering, "a result");
    });
  });
}
