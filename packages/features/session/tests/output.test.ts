import { describe, expect, it } from "bun:test";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { EXACT_LIMITS } from "@acharapakha/factory-platform/scan";
import type { Secret } from "@acharapakha/factory-ports/secret-store";
import type { RuntimeEvent, RuntimeValues } from "@acharapakha/factory-ports/worker-runtime";
import * as session from "../src/activities/host/index.ts";

const provider = "synthetic-provider-value";
const previous = "synthetic-earlier-value";
const bearer = "synthetic-run-value";
const contained = "synthetic-contained-value";
const active = {
  provider: [Buffer.from(provider)],
  rotated: [Buffer.from(previous)],
  runToken: Buffer.from(bearer),
};

function secret(value: string): Secret {
  return {
    reveal: () => Buffer.from(value),
    revealText: () => value,
    toJSON: () => "[secret]",
    toString: () => "[secret]",
  };
}

function fixture() {
  const released: [string, Uint8Array][] = [];
  const quarantined: Uint8Array[] = [];
  const incidents: string[] = [];
  const host: session.OutputHost = {
    projectId: "example",
    activeValues: () => active,
    store: { list: async () => ok([]), get: async (name) => err({ kind: "not_found", name }) },
    release: async (kind, bytes) => {
      released.push([kind, bytes]);
    },
    quarantine: async (bytes) => {
      quarantined.push(bytes);
    },
    contain: async (reason) => {
      incidents.push(reason);
    },
  };
  return { host, released, quarantined, incidents };
}

async function* events(...parts: string[]): AsyncIterable<RuntimeEvent<RuntimeValues>> {
  yield { type: "session.started", nativeSessionId: provider, cliVersion: "1" };
  for (const text of parts) {
    yield { type: "assistant.text", text };
    yield { type: "working" };
    yield { type: "tool.requested", tool: bearer, callId: text };
    yield { type: "tool.completed", tool: bearer, callId: text, status: "ok" };
  }
  yield { type: "turn.completed", stopReason: "end" };
}

function output(kind: "artifact" | "journal" | "log", text: string): session.SessionOutput {
  const bytes = Buffer.from(text);
  return { kind, byteLength: bytes.length, chunks: [bytes.subarray(0, 5), bytes.subarray(5)] };
}

async function blocked(
  input: session.SessionOutput,
  reason: session.OutputReason,
  changes: Partial<session.OutputHost> = {},
) {
  const { host, released, quarantined, incidents } = fixture();
  const result = await session.handleOutput({ ...host, ...changes }, input);
  expect(result).toStrictEqual(err({ kind: reason }));
  expect(released).toStrictEqual([]);
  expect(incidents).toStrictEqual([reason]);
  expect(quarantined.length).toBe(1);
  return Buffer.concat(quarantined);
}

// Why: an empty or incomplete set of trusted values would let a clean scan prove too little.
const missing: Record<string, Partial<session.OutputHost>> = {
  "absent bearer": { activeValues: () => ({ ...active, runToken: Buffer.alloc(0) }) },
  "failed refresh": {
    activeValues: () => {
      throw new Error(provider);
    },
  },
  "unreadable list": {
    store: { ...fixture().host.store, list: async () => err({ kind: "io", name: null, message: provider }) },
  },
  "missing listed value": { store: { ...fixture().host.store, list: async () => ok(["contained/example/case/0"]) } },
};

describe("output", () => {
  // Why: tool records between text frames must not break an exact match or enter the transcript.
  it("a split encoded login is confined to private quarantine", async () => {
    const encoded = Buffer.from(provider).toString("base64");
    const bytes = await blocked(
      { kind: "transcript", events: events(encoded.slice(0, 7), encoded.slice(7)) },
      "exact_match",
    );
    expect(bytes.toString()).toBe(encoded);
  });

  // Why: a stop can come before the program named its session. What it still wrote is searched like all else.
  it("text that was dropped before the session began is searched", async () => {
    async function* stopped(): AsyncIterable<RuntimeEvent<RuntimeValues>> {
      yield { type: "assistant.text", text: provider.slice(0, 7), dropped: true };
      yield { type: "assistant.text", text: provider.slice(7), dropped: true };
      yield { type: "error", errorClass: "transient", detail: "interrupted_stop" };
    }
    expect((await blocked({ kind: "transcript", events: stopped() }, "incomplete")).toString()).toBe(provider);
  });

  // Why: the other provider's address is private even when the current program never uses it.
  it("every output checks all account addresses", async () => {
    const accountEmails = ["one@example.invalid", "two@example.invalid"];
    for (const kind of ["journal", "artifact", "log"] as const) {
      await blocked(output(kind, "Ask Two@Example.invalid"), "exact_match", {
        activeValues: () => ({ ...active, accountEmails }),
      });
    }
  });

  // Why: the program may not say which account it uses. The other values are still looked for.
  it("without a known account address the scan checks the other values", async () => {
    const activeValues = () => ({ ...active, provider: [], accountEmails: [] });
    const { host, released } = fixture();
    expect((await session.handleOutput({ ...host, activeValues }, output("journal", "fine"))).ok).toBe(true);
    expect(released.length).toBe(1);
    await blocked(output("journal", bearer), "exact_match", { activeValues });
  });

  // Why: even a clean transcript must keep native IDs, tool data and text out of the public result.
  it("only the content sink receives clean transcript text", async () => {
    const { host, released } = fixture();
    const result = await session.handleOutput(host, { kind: "transcript", events: events("hi", " ", "🌍") });
    expect(result).toStrictEqual(ok({ kind: "transcript", byteLength: 7 }));
    expect(released).toStrictEqual([["transcript", Buffer.from("hi 🌍")]]);
    expect(released[0]?.[1].buffer.byteLength).toBe(7);
  });

  // Why: reading the login only before collection misses refreshes during a write.
  it("a journal checks the active interval at completion, including replaced credentials", async () => {
    let complete = false;
    async function* chunks() {
      yield Buffer.from(previous.slice(0, 9));
      yield Buffer.from(previous.slice(9));
      complete = true;
    }
    await blocked({ kind: "journal", chunks: chunks(), byteLength: previous.length }, "exact_match", {
      activeValues: () => (complete ? active : { ...active, rotated: [] }),
    });
  });

  // Why: a producer can reuse a byte buffer after each write, changing bytes already emitted.
  it("a split run bearer in reused artifact storage is withheld", async () => {
    function* chunks() {
      const bytes = Buffer.from(bearer);
      yield bytes.subarray(0, 6);
      bytes.fill(0, 0, 6);
      yield bytes.subarray(6);
    }
    expect(
      (await blocked({ kind: "artifact", chunks: chunks(), byteLength: bearer.length }, "exact_match")).toString(),
    ).toBe(bearer);
  });

  // Why: log text is never telemetry, even if it passes the exact scan.
  it("logs are scanned and project only counters and fixed fields", async () => {
    await blocked(output("log", provider), "exact_match");
    const { host, released } = fixture();
    expect(await session.handleOutput(host, output("log", "private"))).toStrictEqual(
      ok({ kind: "log", byteLength: 7 }),
    );
    expect(released).toStrictEqual([]);
  });

  // Why: neither truncating the list nor submitting an oversized batch can detect the last value.
  it("the last project secret beyond one full batch blocks release", async () => {
    const names = Array.from({ length: EXACT_LIMITS.maxValues + 1 }, (_, i) => `contained/example/case/${i}`);
    await blocked(output("artifact", contained), "exact_match", {
      store: {
        list: async () => ok(names),
        get: async (name) => ok(secret(name === names.at(-1) ? contained : "other-synthetic-value")),
      },
    });
  });

  // Why: prefix collisions must not authorize reading another project's secrets.
  it("only the exact project subtree is read, and a binary artifact survives unchanged", async () => {
    const { host, released } = fixture();
    const reads: string[] = [];
    const bytes = Buffer.from([255, 0, 128]);
    const result = await session.handleOutput(
      {
        ...host,
        store: {
          list: async () => ok(["contained/example/case/0", "contained/examples/case/0", "provider/example"]),
          get: async (name) => {
            reads.push(name);
            return ok(secret(contained));
          },
        },
      },
      { kind: "artifact", byteLength: bytes.length, chunks: [bytes] },
    );
    expect(reads).toStrictEqual(["contained/example/case/0"]);
    expect(result).toStrictEqual(ok({ kind: "artifact", byteLength: 3 }));
    expect(released).toStrictEqual([["artifact", bytes]]);
  });

  // Why: an invalid project must not silently select an empty or narrower list.
  it("a project containing a path separator cannot select a secret scope", async () => {
    await blocked(output("journal", "private"), "values_unavailable", { projectId: "example/case" });
  });

  for (const [cause, changes] of Object.entries(missing)) {
    it(`${cause} withholds output without exposing the cause`, async () => {
      await blocked(output("journal", "private"), "values_unavailable", changes);
    });
  }

  // Why: the real scanner refuses short values. A refusal cannot be mistaken for zero findings.
  it("scanner failure quarantines the entire payload", async () => {
    const bytes = await blocked(output("journal", "private"), "scan_failed", {
      activeValues: () => ({ ...active, provider: [Buffer.from("short")] }),
    });
    expect(bytes.toString()).toBe("private");
  });

  // Why: exceeding the report limit still proves that the payload contains a held value.
  it("more matches than the scanner can report still confirm a leak", async () => {
    const text = `${provider} `.repeat(EXACT_LIMITS.maxFindings + 1);
    expect((await blocked(output("journal", text), "exact_match")).toString()).toBe(text);
  });

  // Why: completion requires both the terminal record and clean EOF.
  it("truncated transcripts and bytes after a terminal record are withheld", async () => {
    async function* partial(): AsyncIterable<RuntimeEvent<RuntimeValues>> {
      yield { type: "session.started", nativeSessionId: provider, cliVersion: "1" };
      yield { type: "assistant.text", text: provider.slice(0, 4) };
    }
    async function* trailing() {
      yield* events("done");
      yield* partial();
    }
    for (const stream of [partial(), trailing()]) {
      await blocked({ kind: "transcript", events: stream }, "incomplete");
    }
  });

  // Why: neither a short read nor a source fault after the expected bytes proves completeness.
  it("an interrupted artifact never releases a prefix or the exception", async () => {
    async function* interrupted() {
      yield Buffer.from("part");
      throw new Error(provider);
    }
    for (const chunks of [[Buffer.from("par")], interrupted()]) {
      await blocked({ kind: "artifact", byteLength: 4, chunks }, "incomplete");
    }
  });

  // Why: quarantine retains only the bytes received, even when the expected journal is large.
  it("a truncated journal has a backing buffer sized to the received bytes", async () => {
    for (const prefix of ["", "part"]) {
      const { host, released, quarantined, incidents } = fixture();
      const result = await session.handleOutput(host, {
        kind: "journal",
        byteLength: EXACT_LIMITS.maxInputBytes,
        chunks: prefix ? [Buffer.from(prefix.slice(0, -1)), Buffer.from(prefix.slice(-1))] : [],
      });
      expect(result).toStrictEqual(err({ kind: "incomplete" }));
      expect(released).toStrictEqual([]);
      expect(incidents).toStrictEqual(["incomplete"]);
      expect(quarantined).toStrictEqual([Buffer.from(prefix)]);
      expect(quarantined[0]?.buffer.byteLength).toBe(Buffer.byteLength(prefix));
    }
  });

  // Why: the scanner's input ceiling applies to all writes together, with no truncation.
  it("a journal at the ceiling passes and one extra byte blocks the whole journal", async () => {
    const { host, released } = fixture();
    const bytes = Buffer.alloc(EXACT_LIMITS.maxInputBytes);
    const input = { kind: "journal", byteLength: bytes.length, chunks: [bytes] } as const;
    expect(await session.handleOutput(host, input)).toStrictEqual(ok({ kind: "journal", byteLength: bytes.length }));
    expect(released).toStrictEqual([["journal", bytes]]);
    await blocked({ ...input, chunks: [bytes, Buffer.of(1)] }, "overflow");
  });

  // Why: a failed private write must still trigger containment without leaking storage errors.
  it("quarantine failure cannot suppress the incident", async () => {
    const { host, incidents, released } = fixture();
    const result = await session.handleOutput(
      {
        ...host,
        quarantine: async () => {
          throw new Error(provider);
        },
      },
      output("log", provider),
    );
    expect(result).toStrictEqual(err({ kind: "quarantine_failed" }));
    expect(incidents).toStrictEqual(["exact_match"]);
    expect(released).toStrictEqual([]);
  });

  // Why: containment can fail after quarantine with an error that contains the held value.
  it("containment failure returns a fixed error after quarantine", async () => {
    const { host, quarantined, incidents, released } = fixture();
    const result = await session.handleOutput(
      {
        ...host,
        contain: async (reason) => {
          expect(quarantined).toStrictEqual([Buffer.from(provider)]);
          await host.contain(reason);
          throw new Error(provider);
        },
      },
      output("journal", provider),
    );
    expect(result).toStrictEqual(err({ kind: "containment_failed" }));
    expect(incidents).toStrictEqual(["exact_match"]);
    expect(released).toStrictEqual([]);
  });

  // Why: a sink error on clean content must stay private and must not trigger containment.
  it("release failure returns a fixed error without quarantine or containment", async () => {
    const { host, released, quarantined, incidents } = fixture();
    const result = await session.handleOutput(
      {
        ...host,
        release: async (kind, bytes) => {
          await host.release(kind, bytes);
          throw new Error(provider);
        },
      },
      output("journal", "clean"),
    );
    expect(result).toStrictEqual(err({ kind: "release_failed" }));
    expect(released).toStrictEqual([["journal", Buffer.from("clean")]]);
    expect(quarantined).toStrictEqual([]);
    expect(incidents).toStrictEqual([]);
  });

  // Why: validating one read and returning another can put untrusted text in a fixed field.
  it("a changing output kind cannot smuggle text into the summary", async () => {
    const input: session.SessionOutput = { kind: "transcript", events: events("clean") };
    let first = true;
    Object.defineProperty(input, "kind", {
      get() {
        if (!first) return "transcript";
        first = false;
        return provider;
      },
    });
    await blocked(input, "incomplete");
  });

  // Why: a stream can fail during cleanup after the host stops reading an oversized write.
  it("a failed iterator close still opens just one incident", async () => {
    async function* chunks() {
      yield Buffer.from("extra");
    }
    const stream = chunks();
    stream.return = async () => {
      throw new Error(provider);
    };
    await blocked({ kind: "artifact", byteLength: 1, chunks: stream }, "incomplete");
  });
});
