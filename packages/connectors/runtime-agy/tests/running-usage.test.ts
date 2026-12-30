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
