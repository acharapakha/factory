import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { liveTurn, plantFiles } from "@acharapakha/factory-platform/host-program/check";

describe("live turn", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "live-turn-"));
  });
  afterEach(async () => {
    if (!folder) return;
    const root = folder;
    folder = "";
    await rm(root, { recursive: true, force: true });
  });
  // A real model may be the only one to show a bait: each mark in its answer has to count against its own route.
  for (const [route, mark] of [
    ["attachment", "attachment"],
    ["projectRules", "rules"],
    ["skills", "skill"],
    ["hooks", "hook"],
  ] as const)
    it(`a live turn that repeats the mark of ${route} exposes only that route`, async () => {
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
        signal: new AbortController().signal,
      });
      expect(completed).toBe(true);
      expect([...exposed]).toStrictEqual([route]);
      expect(closed).toStrictEqual(["session", "server"]);
    });
});
