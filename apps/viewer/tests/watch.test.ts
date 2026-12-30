import { expect, it, jest, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import { watch } from "../src/bindings/watch.ts";

const { silence }: { silence: object } = JSON.parse(
  readFileSync(new URL("../../../packages/contracts/fixtures/clients/watch.json", import.meta.url), "utf8"),
);
const projectId = "proj-1";
const runId = "run-1";
const snapshot = {
  startedAt: "2026-01-02T03:04:06.000Z",
  idleMs: 30000,
  view: { variant: "visible", command: "make", lines: ["first"], cut: false, partial: false },
  end: null,
};

async function follow(commands: boolean, replies: unknown[], turns: number[] = []) {
  const operations = commands ? ["GetRunActivity", "GetRunCommand"] : ["GetRunActivity"];
  const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
  let polls = 0;
  let reads = 0;
  const network = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const path = new URL(String(input)).pathname;
        const answer = (value: unknown) => Response.json(value, { headers: { "Cache-Control": "no-store" } });
        if (path.endsWith("/capabilities"))
          return answer({ versions, projectId, name: "demo", operations, channels: [] });
        if (path.endsWith("/activity"))
          return answer(
            polls++ < replies.length ? { ...silence, turn: turns[polls - 1] ?? 1 } : { ...silence, phase: "completed" },
          );
        if (path === "/v1/projects/proj-1/runs/run-1/command") return answer(await replies[reads++]);
        throw new Error("Unexpected read");
      },
      { preconnect: fetch.preconnect },
    ),
  );
  const binding = { baseUrl: "https://example.test", token: "synthetic", projectId, commands };
  const display: unknown[] = [];
  jest.useFakeTimers();
  try {
    const result = watch(binding, runId, "unused", new AbortController(), () => ({
      capabilities: () => ({ port: "attach-view", connector: "test", readOnly: true, workerInput: false }),
      health: async () => ({ status: "ok" }),
      start: async () => ({ ok: true, value: { id: "view" } }),
      open: async () => ({ ok: true, value: { ended: new Promise<never>(() => {}) } }),
      append(_, row) {
        display.push(row);
        return { ok: true, value: undefined };
      },
      close: async () => {},
      stop: async () => {},
    }));
    await jest.advanceTimersByTimeAsync(10000);
    expect(await result).toBe("closed");
    return { display, reads };
  } finally {
    jest.useRealTimers();
    network.mockRestore();
  }
}

// Why: activity can stay silent throughout a command, even when a command read fails and recovers.
it("refreshes on unchanged activity and clears a failed read without ending the view", async () => {
  const reply = { projectId, runId, turn: 1, snapshot };
  const { display } = await follow(true, [reply, { bad: "private" }, { ...reply, snapshot: null }]);
  expect(display).toEqual([
    expect.objectContaining({ role: "reviewer" }),
    { command: { ...snapshot, elapsedMs: 37000 } },
    { command: "failed" },
    { command: null },
  ]);
});

// Why: older servers still offer activity and must not receive unsupported requests.
it("explains an absent command read once and keeps showing activity", async () => {
  const { display, reads } = await follow(false, [null, null]);
  expect(reads).toBe(0);
  expect(display).toEqual([expect.objectContaining({ role: "reviewer" }), { command: "unsupported" }]);
});

// Why: the activity and command reads can straddle a turn change.
it("never labels another turn's output as the displayed turn", async () => {
  const { display } = await follow(true, [{ projectId, runId, turn: 2, snapshot }]);
  expect(display).toEqual([expect.objectContaining({ role: "reviewer" }), { command: "failed" }]);
});

// Why: the previous command must disappear when the turn changes even while the next read is pending.
it("clears command text with the new turn header", async () => {
  const { display } = await follow(
    true,
    [{ projectId, runId, turn: 1, snapshot }, new Promise<never>(() => {})],
    [1, 2],
  );
  expect(display.slice(-2)).toContainEqual({ command: null });
  expect(display.slice(-2)).toContainEqual(expect.objectContaining({ counters: { turn: 2 } }));
});
