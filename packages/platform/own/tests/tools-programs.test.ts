import "@acharapakha/factory-testkit-processes";
import { afterEach, beforeEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Answer, standInFor } from "@acharapakha/factory-testkit-processes";
import { acceptOwn, addOwn, listOwn, runOwnTool } from "../src/index.ts";
import { git } from "./repository.ts";

describe("tools programs", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "factory-own-tools-"));
  });
  afterEach(async () => {
    try {
      if (root !== undefined) await rm(root, { recursive: true, force: true });
    } finally {
      jest.useRealTimers();
      mock.restore();
    }
  });

  it("the 60 second limit kills the command and its process group", async () => {
    await addOwn(
      root,
      {
        kind: "tool",
        name: "wiki",
        why: "Read a page",
        files: [
          {
            path: "tool.yaml",
            bytes: JSON.stringify({ description: "Read a page", command: ["wiki", "wait"], input: { type: "object" } }),
          },
        ],
      },
      git,
    );
    const [entry] = await listOwn(root, git);
    if (!entry) expect.unreachable();
    expect(await acceptOwn(root, "wiki", entry.digest, "tool", git)).toBe(true);

    const started = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<Answer>();
    standInFor({
      wiki({ args, input }) {
        expect(args).toEqual(["wait"]);
        expect(input).toBe("{}");
        started.resolve();
        return stopped.promise;
      },
    });
    const kill = spyOn(process, "kill").mockImplementation(() => {
      stopped.resolve({ signal: "SIGKILL" });
      return true;
    });
    jest.useFakeTimers();
    const result = runOwnTool(root, { name: "wiki", input: {} }, undefined, undefined, git);
    await started.promise;
    jest.advanceTimersByTime(59_999);
    expect(kill).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(kill.mock.calls[0]).toEqual([expect.any(Number), "SIGKILL"]);
    const group = kill.mock.calls[0]?.[0];
    expect(group).toBeLessThan(0);
    jest.useRealTimers();
    expect(await result).toStrictEqual({ ok: false, error: "deadline" });
  });
});
