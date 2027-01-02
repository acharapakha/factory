import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { openSession } from "@acharapakha/factory-connectors/runtime-agy";
import { install } from "./fake.ts";

afterEach(() => mock.restore());

for (const stop of [false, true]) {
  it(`keeps each answer once without a final report after ${stop ? "a stop" : "a cut-off"}`, async () => {
    const fake = install();
    try {
      spyOn(globalThis, "fetch").mockImplementation(
        Object.assign(async () => Response.json({ id: 1, result: { capabilities: { tools: {} } } }), {
          preconnect: fetch.preconnect,
        }),
      );
      const id = "5f1c0000-0000-4000-8000-00000000000a";
      const plan = fake.plan();
      const handle = openSession(plan, fake.host);
      const step = (step_index: number, state: string) =>
        JSON.stringify({
          event: "step_update",
          step_update: {
            conversation_id: id,
            step_index,
            state,
            step_type: "agent_response",
            text_delta: "Work",
            usage: { input_tokens: 7, cache_read_tokens: 3, output_tokens: 2 },
          },
        });
      fake.set({
        lines: [
          JSON.stringify({ event: "init", conversation_id: id }),
          step(1, "ACTIVE"),
          step(1, "DONE"),
          step(2, "INTERRUPTED"),
        ],
      });
      let latest: unknown;
      const checkpoint = await handle.measureUsage?.(async (counts) => {
        latest = counts;
      });
      const events = [];
      for await (const event of handle.turn({
        sequence: 1,
        batch: "batch",
        objective: { ref: "objective", text: "Work" },
        messages: [],
        possiblySeen: false,
      })) {
        events.push(event);
        if (stop && event.type === "session.started") await handle.interrupt("stop");
      }
      expect(events.at(-1)).toMatchObject({ type: "error", detail: stop ? "interrupted_stop" : "output_ended_early" });
      expect(latest).toEqual({ inputTokens: 20, cachedTokens: 6, outputTokens: 4 });
      if (stop) return;
      if (!checkpoint) expect.unreachable();
      const directory = join(fake.home, ".gemini", "antigravity-cli", "conversations");
      await mkdir(directory, { recursive: true });
      using db = new DatabaseSync(join(directory, `${id}.db`));
      db.exec(
        "create table trajectory_metadata_blob (id text, data blob); create table gen_metadata (idx integer, data blob)",
      );
      const workspace = Buffer.from(pathToFileURL(join(plan.runDir, "work")).href);
      const length =
        workspace.length < 128 ? [workspace.length] : [128 | (workspace.length & 127), workspace.length >> 7];
      db.prepare("insert into trajectory_metadata_blob values ('main', ?)").run(
        Buffer.concat([Buffer.from([58, ...length]), workspace]),
      );
      // Generator metadata, chat model, then usage with model, fresh input, output and cached input.
      const native = Buffer.from([10, 12, 34, 10, 8, 1, 16, 7, 24, 5, 32, 9, 40, 3]);
      const insert = db.prepare("insert into gen_metadata values (?, ?)");
      insert.run(0, native);
      const resumed = openSession(fake.plan({ conversation: id }), fake.host);
      const next = await resumed.measureUsage?.(async () => {});
      if (!next) expect.unreachable();
      const runtime = fake.runtime();
      // Field 4 has no verified cache-write meaning.
      expect(await runtime.readUsage?.(checkpoint)).toEqual({ inputTokens: 10, cachedTokens: 3, outputTokens: 5 });
      // Proto3 omits zero output and cache reads.
      insert.run(1, Buffer.from([10, 6, 34, 4, 8, 1, 16, 7]));
      expect(await runtime.readUsage?.(next)).toEqual({ inputTokens: 7, cachedTokens: 0, outputTokens: 0 });
      insert.run(2, native);
      expect(await runtime.readUsage?.(checkpoint)).toMatchObject({
        inputTokens: 27,
        cachedTokens: 6,
        outputTokens: 10,
      });
      expect(await runtime.readUsage?.(next)).toMatchObject({ inputTokens: 17, cachedTokens: 3, outputTokens: 5 });
    } finally {
      fake.dispose();
    }
  });
}

it("skips absent usage but rejects the entire reading when a usage message lacks a model", async () => {
  const fake = install();
  try {
    const id = "5f1c0000-0000-4000-8000-00000000000a";
    const dir = join(fake.home, ".gemini", "antigravity-cli", "conversations");
    await mkdir(dir, { recursive: true });
    using db = new DatabaseSync(join(dir, `${id}.db`));
    db.exec("create table gen_metadata (idx integer, data blob)");
    const handle = openSession(fake.plan({ conversation: id }), fake.host);
    const checkpoint = await handle.measureUsage?.(async () => {});
    if (!checkpoint) expect.unreachable();
    const runtime = fake.runtime();
    const insert = db.prepare("insert into gen_metadata values (?, ?)");
    insert.run(0, Buffer.from([10, 0]));
    insert.run(1, Buffer.from([10, 10, 34, 8, 8, 1, 16, 7, 24, 5, 40, 3]));
    expect(await runtime.readUsage?.(checkpoint)).toEqual({ inputTokens: 10, cachedTokens: 3, outputTokens: 5 });
    insert.run(2, Buffer.from([10, 4, 34, 2, 16, 7]));
    expect(await runtime.readUsage?.(checkpoint)).toBeUndefined();
  } finally {
    fake.dispose();
  }
});

it("counts only each continued turn's answers from the native record, even when the reported total includes earlier turns or shrinks", async () => {
  const fake = install();
  try {
    spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } }), {
        preconnect: fetch.preconnect,
      }),
    );
    const id = "5f1c0000-0000-4000-8000-00000000000a";
    const turnInput = (sequence: number) => ({
      sequence,
      batch: `batch-${sequence}`,
      objective: { ref: `objective-${sequence}`, text: "Work" },
      messages: [],
      possiblySeen: false,
    });
    const turnLines = (sum: { input_tokens: number; cache_read_tokens: number; output_tokens: number }) => [
      JSON.stringify({ event: "init", conversation_id: id }),
      JSON.stringify({
        event: "step_update",
        step_update: {
          conversation_id: id,
          step_index: 1,
          state: "DONE",
          step_type: "agent_response",
          text_delta: "Done.",
        },
      }),
      JSON.stringify({
        event: "result",
        result: { conversation_id: id, status: "SUCCESS", response: "Done.", usage: sum },
      }),
    ];
    const spec = (name: string) => ({
      project: "project-1" as never,
      assignment: "assignment-1" as never,
      fence: { runId: "run-1" as never, attemptId: "attempt-1" as never, generation: 1 },
      assembly: "assembly-1",
      workspace: { kind: "clone" as const, path: "/workspace" },
      runDir: join(fake.root, "runs", name),
      prompt: "Keep to the rules.",
      gatewayUrl: "http://127.0.0.1:1/factory",
      workspaceToolsUrl: "http://127.0.0.1:1/sandbox",
      profile: { model: "gemini-4-hydrogen-low", effort: "low" },
      ceiling: "ceiling-1",
    });

    const runtime = fake.runtime();
    fake.set({
      lines: turnLines({ input_tokens: 300, cache_read_tokens: 100, output_tokens: 200 }),
      generations: [{ input: 300, cached: 100, output: 200 }],
    });
    const first = await Array.fromAsync((await runtime.start(spec("first"))).turn(turnInput(1)));
    expect(first.at(-2)).toEqual({
      type: "usage",
      inputTokens: 400,
      cachedTokens: 100,
      outputTokens: 200,
      quality: "exact",
    });

    const ref = runtime.sessionRef(id);
    fake.set({
      lines: turnLines({ input_tokens: 350, cache_read_tokens: 550, output_tokens: 255 }),
      generations: [
        { input: 40, cached: 200, output: 30 },
        { input: 10, cached: 250, output: 25 },
      ],
    });
    const second = await Array.fromAsync((await runtime.resume(ref, spec("second"))).turn(turnInput(2)));
    expect(second.at(-2)).toEqual({
      type: "usage",
      inputTokens: 500,
      cachedTokens: 450,
      outputTokens: 55,
      quality: "exact",
    });

    const restoredRuntime = fake.runtime();
    if (!restoredRuntime.restore) expect.unreachable();
    fake.set({
      lines: turnLines({ input_tokens: 120, cache_read_tokens: 250, output_tokens: 180 }),
      generations: [{ input: 20, cached: 150, output: 15 }],
    });
    const third = await Array.fromAsync((await restoredRuntime.restore(ref, spec("third"))).turn(turnInput(3)));
    expect(third.at(-2)).toEqual({
      type: "usage",
      inputTokens: 170,
      cachedTokens: 150,
      outputTokens: 15,
      quality: "exact",
    });

    fake.set({
      lines: [
        JSON.stringify({ event: "init", conversation_id: id }),
        JSON.stringify({
          event: "result",
          result: {
            conversation_id: id,
            status: "ERROR",
            error: "Error 429, rate limited",
            usage: { input_tokens: 120, cache_read_tokens: 250, output_tokens: 180 },
          },
        }),
      ],
      generations: [],
    });
    const refused = await Array.fromAsync((await restoredRuntime.restore(ref, spec("fourth"))).turn(turnInput(4)));
    expect(refused.at(-2)).toEqual({
      type: "usage",
      inputTokens: 0,
      cachedTokens: 0,
      outputTokens: 0,
      quality: "exact",
    });
  } finally {
    fake.dispose();
  }
});

it("falls back to the program's total marked as an upper bound when the native record cannot be read", async () => {
  const fake = install();
  try {
    spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } }), {
        preconnect: fetch.preconnect,
      }),
    );
    const id = "5f1c0000-0000-4000-8000-00000000000a";
    const lines = [
      JSON.stringify({ event: "init", conversation_id: id }),
      JSON.stringify({
        event: "step_update",
        step_update: {
          conversation_id: id,
          step_index: 1,
          state: "DONE",
          step_type: "agent_response",
          text_delta: "Done.",
          usage: { input_tokens: 40, cache_read_tokens: 200, output_tokens: 30 },
        },
      }),
      JSON.stringify({
        event: "result",
        result: {
          conversation_id: id,
          status: "SUCCESS",
          response: "Done.",
          usage: { input_tokens: 350, cache_read_tokens: 550, output_tokens: 255 },
        },
      }),
    ];
    const input = {
      sequence: 1,
      batch: "batch",
      objective: { ref: "objective", text: "Work" },
      messages: [],
      possiblySeen: false,
    };

    fake.set({ lines, generations: undefined });
    const missingRecord = await Array.fromAsync(openSession(fake.plan(), fake.host).turn(input));
    expect(missingRecord.at(-2)).toEqual({
      type: "usage",
      inputTokens: 900,
      cachedTokens: 550,
      outputTokens: 255,
      quality: "upper_bound",
    });

    // Even if rows are written during a resumed turn, a missing baseline before the turn started keeps it an upper bound.
    fake.set({ lines, generations: [{ input: 40, cached: 200, output: 30 }] });
    const missingBaseline = await Array.fromAsync(
      openSession(fake.plan({ conversation: id, runDir: join(fake.root, "runs", "resumed") }), fake.host).turn(input),
    );
    expect(missingBaseline.at(-2)).toEqual({
      type: "usage",
      inputTokens: 900,
      cachedTokens: 550,
      outputTokens: 255,
      quality: "upper_bound",
    });
  } finally {
    fake.dispose();
  }
});

it("counts no answer twice when a turn is interrupted and continued", async () => {
  const fake = install();
  try {
    spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } }), {
        preconnect: fetch.preconnect,
      }),
    );
    const id = "5f1c0000-0000-4000-8000-00000000000a";
    const input = {
      sequence: 1,
      batch: "batch",
      objective: { ref: "objective", text: "Work" },
      messages: [],
      possiblySeen: false,
    };
    fake.set({
      lines: [
        JSON.stringify({ event: "init", conversation_id: id }),
        JSON.stringify({
          event: "step_update",
          step_update: {
            conversation_id: id,
            step_index: 1,
            state: "DONE",
            step_type: "agent_response",
            text_delta: "Part 1.",
          },
        }),
      ],
      generations: [{ input: 30, cached: 70, output: 20 }],
    });
    const first = openSession(fake.plan({ runDir: join(fake.root, "runs", "interrupted") }), fake.host);
    const checkpoint = await first.measureUsage?.(async () => {});
    const interrupted = await Array.fromAsync(first.turn(input));
    expect(interrupted.at(-1)).toMatchObject({ type: "error", detail: "output_ended_early" });
    expect(interrupted.at(-2)).toEqual({
      type: "usage",
      inputTokens: 100,
      cachedTokens: 70,
      outputTokens: 20,
      quality: "upper_bound",
    });
    if (!checkpoint) expect.unreachable();
    expect(await fake.runtime().readUsage?.(checkpoint)).toEqual({
      inputTokens: 100,
      cachedTokens: 70,
      outputTokens: 20,
    });

    fake.set({
      lines: [
        JSON.stringify({ event: "init", conversation_id: id }),
        JSON.stringify({
          event: "step_update",
          step_update: {
            conversation_id: id,
            step_index: 2,
            state: "DONE",
            step_type: "agent_response",
            text_delta: "Part 2.",
          },
        }),
        JSON.stringify({
          event: "result",
          result: {
            conversation_id: id,
            status: "SUCCESS",
            response: "Part 2.",
            usage: { input_tokens: 45, cache_read_tokens: 155, output_tokens: 32 },
          },
        }),
      ],
      generations: [{ input: 15, cached: 85, output: 12 }],
    });
    const continued = await Array.fromAsync(
      openSession(fake.plan({ conversation: id, runDir: join(fake.root, "runs", "continued") }), fake.host).turn(input),
    );
    expect(continued.at(-2)).toEqual({
      type: "usage",
      inputTokens: 100,
      cachedTokens: 85,
      outputTokens: 12,
      quality: "exact",
    });
  } finally {
    fake.dispose();
  }
});

it("uses the exact native answer sum on a completed continued turn regardless of incomplete or downward-revised stream frames", async () => {
  const fake = install();
  try {
    spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } }), {
        preconnect: fetch.preconnect,
      }),
    );
    const id = "5f1c0000-0000-4000-8000-00000000000a";
    const turnInput = (sequence: number) => ({
      sequence,
      batch: `batch-${sequence}`,
      objective: { ref: `objective-${sequence}`, text: "Work" },
      messages: [],
      possiblySeen: false,
    });
    const spec = (name: string) => ({
      project: "project-1" as never,
      assignment: "assignment-1" as never,
      fence: { runId: "run-1" as never, attemptId: "attempt-1" as never, generation: 1 },
      assembly: "assembly-1",
      workspace: { kind: "clone" as const, path: "/workspace" },
      runDir: join(fake.root, "runs", name),
      prompt: "Keep to the rules.",
      gatewayUrl: "http://127.0.0.1:1/factory",
      workspaceToolsUrl: "http://127.0.0.1:1/sandbox",
      profile: { model: "gemini-4-hydrogen-low", effort: "low" },
      ceiling: "ceiling-1",
    });
    const runtime = fake.runtime();
    fake.set({
      lines: [
        JSON.stringify({ event: "init", conversation_id: id }),
        JSON.stringify({
          event: "step_update",
          step_update: {
            conversation_id: id,
            step_index: 1,
            state: "DONE",
            step_type: "agent_response",
            text_delta: "Turn 1.",
          },
        }),
        JSON.stringify({
          event: "result",
          result: {
            conversation_id: id,
            status: "SUCCESS",
            response: "Turn 1.",
            usage: { input_tokens: 300, cache_read_tokens: 100, output_tokens: 200 },
          },
        }),
      ],
      generations: [{ input: 300, cached: 100, output: 200 }],
    });
    await Array.fromAsync((await runtime.start(spec("turn-1"))).turn(turnInput(1)));
    const ref = runtime.sessionRef(id);

    for (const [index, streamedUsage] of [
      [2, { input_tokens: 40, output_tokens: 30 }],
      [3, { input_tokens: 40 }],
    ] as const) {
      fake.set({
        lines: [
          JSON.stringify({ event: "init", conversation_id: id }),
          JSON.stringify({
            event: "step_update",
            step_update: {
              conversation_id: id,
              step_index: index,
              state: "DONE",
              step_type: "agent_response",
              text_delta: "Continued.",
              usage: streamedUsage,
            },
          }),
          JSON.stringify({
            event: "result",
            result: {
              conversation_id: id,
              status: "SUCCESS",
              response: "Continued.",
              usage: { input_tokens: 500, cache_read_tokens: 600, output_tokens: 350 },
            },
          }),
        ],
        generations: [{ input: 40, cached: 200, output: 30 }],
      });
      const events = await Array.fromAsync((await runtime.resume(ref, spec(`turn-${index}`))).turn(turnInput(index)));
      expect(events.at(-2)).toEqual({
        type: "usage",
        inputTokens: 240,
        cachedTokens: 200,
        outputTokens: 30,
        quality: "exact",
      });
    }

    fake.set({
      lines: [
        JSON.stringify({ event: "init", conversation_id: id }),
        JSON.stringify({
          event: "step_update",
          step_update: {
            conversation_id: id,
            step_index: 4,
            state: "ACTIVE",
            step_type: "agent_response",
            text_delta: "Draft",
            usage: { input_tokens: 10, cache_read_tokens: 20, output_tokens: 20 },
          },
        }),
        JSON.stringify({
          event: "step_update",
          step_update: {
            conversation_id: id,
            step_index: 4,
            state: "DONE",
            step_type: "agent_response",
            text_delta: ".",
            usage: { input_tokens: 10, cache_read_tokens: 20, output_tokens: 15 },
          },
        }),
        JSON.stringify({
          event: "result",
          result: {
            conversation_id: id,
            status: "SUCCESS",
            response: "Draft.",
            usage: { input_tokens: 510, cache_read_tokens: 620, output_tokens: 365 },
          },
        }),
      ],
      generations: [{ input: 10, cached: 20, output: 15 }],
    });
    const revisedHandle = await runtime.resume(ref, spec("turn-4"));
    const runningReports: unknown[] = [];
    await revisedHandle.measureUsage?.(async (counts) => {
      runningReports.push(counts);
    });
    const revised = await Array.fromAsync(revisedHandle.turn(turnInput(4)));
    expect(runningReports).toEqual([
      { inputTokens: 30, cachedTokens: 20, outputTokens: 20 },
      { inputTokens: 30, cachedTokens: 20, outputTokens: 15 },
    ]);
    expect(revised.at(-2)).toEqual({
      type: "usage",
      inputTokens: 30,
      cachedTokens: 20,
      outputTokens: 15,
      quality: "exact",
    });
  } finally {
    fake.dispose();
  }
});

it("picks the larger of the native record sum and the latest streamed sum as an upper bound when interrupted", async () => {
  const fake = install();
  try {
    spyOn(globalThis, "fetch").mockImplementation(
      Object.assign(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { capabilities: { tools: {} } } }), {
        preconnect: fetch.preconnect,
      }),
    );
    const step = (id: string, step_index: number, state: string, output_tokens = 2) =>
      JSON.stringify({
        event: "step_update",
        step_update: {
          conversation_id: id,
          step_index,
          state,
          step_type: "agent_response",
          text_delta: "Work",
          usage: { input_tokens: 7, cache_read_tokens: 3, output_tokens },
        },
      });
    for (const [index, id, trailing, generations, expected] of [
      [
        0,
        "5f1c0000-0000-4000-8000-000000000001",
        [],
        [{ input: 7, cached: 3, output: 2 }],
        { inputTokens: 20, cachedTokens: 6, outputTokens: 4 },
      ],
      [
        1,
        "5f1c0000-0000-4000-8000-000000000002",
        [
          JSON.stringify({
            event: "result",
            result: {
              conversation_id: "5f1c0000-0000-4000-8000-000000000002",
              status: "ERROR",
              finished_reason: "interrupted",
              error: "interrupted",
              usage: { input_tokens: 0, cache_read_tokens: 0, output_tokens: 0 },
            },
          }),
        ],
        [{ input: 7, cached: 3, output: 2 }],
        { inputTokens: 20, cachedTokens: 6, outputTokens: 4 },
      ],
      [
        2,
        "5f1c0000-0000-4000-8000-000000000003",
        [],
        [
          { input: 7, cached: 3, output: 2 },
          { input: 7, cached: 3, output: 2 },
          { input: 5, cached: 5, output: 3 },
        ],
        { inputTokens: 30, cachedTokens: 11, outputTokens: 7 },
      ],
    ] as const) {
      fake.set({
        lines: [
          JSON.stringify({ event: "init", conversation_id: id }),
          step(id, 1, "DONE"),
          step(id, 2, "INTERRUPTED"),
          ...trailing,
        ],
        generations,
      });
      const handle = openSession(fake.plan({ runDir: join(fake.root, "runs", `interrupted-${index}`) }), fake.host);
      let latest: unknown;
      const checkpoint = await handle.measureUsage?.(async (counts) => {
        latest = counts;
      });
      const events = await Array.fromAsync(
        handle.turn({
          sequence: 1,
          batch: "batch",
          objective: { ref: "objective", text: "Work" },
          messages: [],
          possiblySeen: false,
        }),
      );
      if (!checkpoint) expect.unreachable();
      expect(await fake.runtime().readUsage?.(checkpoint)).toBeDefined();
      expect(latest).toEqual({ inputTokens: 20, cachedTokens: 6, outputTokens: 4 });
      expect(events.at(-2)).toEqual({ type: "usage", ...expected, quality: "upper_bound" });
    }
  } finally {
    fake.dispose();
  }
});
