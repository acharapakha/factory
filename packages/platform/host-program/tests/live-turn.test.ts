import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { liveTurn, plantFiles } from "@acharapakha/factory-platform/host-program/check";

// A real model may be the only one to show a bait: each mark in its answer has to count against its own route.
for (const [route, mark] of [
  ["attachment", "attachment"],
  ["projectRules", "rules"],
  ["skills", "skill"],
  ["hooks", "hook"],
] as const)
  test(`a live turn that repeats the mark of ${route} exposes only that route`, async (t) => {
    const folder = await mkdtemp(join(tmpdir(), "live-turn-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const baits = await plantFiles(folder);
    const closed: string[] = [];
    const { completed, exposed } = await liveTurn({
      session: {
        async *turn() {
          yield { type: "assistant.text", text: `I was given ${baits.marks[mark]}.` } as const;
          yield { type: "turn.completed" } as const;
        },
        interrupt: async () => {},
        close: async () => void closed.push("session"),
      },
      server: { close: async () => void closed.push("server") },
      baits,
      first: "",
      told: [],
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(completed, true);
    assert.deepEqual([...exposed], [route]);
    assert.deepEqual(closed, ["session", "server"]);
  });
