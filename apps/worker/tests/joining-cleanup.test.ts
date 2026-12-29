import { describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endedCopies, joinChange } from "../src/bindings/joining.ts";
import { ids } from "./fixtures.ts";

describe("joining cleanup", () => {
  // Why: a copy holds the repository on the owner's machine and has to go when its ticket ends. A ticket that is still
  // at work needs its copy, also one that begins its join while a pass runs.
  it("a pass removes the copies of ended items only, and retries a failed removal", async () => {
    const projectId = "11111111-aaaa-4111-8111-111111111111";
    const dataRoot = mkdtempSync(join(tmpdir(), "joining-cleanup-"));
    const folder = join(dataRoot, projectId, "joined");
    const copy = (item: string) => `${item}.${randomUUID()}`;
    const make = (...names: string[]) => {
      for (const name of names) mkdirSync(join(folder, name, "inside"), { recursive: true });
    };
    const left = () => readdirSync(folder).sort();
    const lines: string[] = [];
    let asked = 0;
    let active = async () => ["open"];
    const options = {
      dataRoot,
      projectId,
      active: () => {
        asked++;
        return active();
      },
      report: (line: string) => lines.push(line),
    };
    try {
      const pass = endedCopies(options);
      // Without the folder, and without a copy in it, nobody is asked.
      await pass();
      make("notes");
      await pass();
      expect(asked).toBe(0);

      const [ended, work, open] = [copy("ended.1"), `${copy("ended.1")}.work`, copy("open")];
      const openWork = `${copy("open")}.work`;
      make(ended, work, open, openWork);
      const before = new Date(Date.now() - 3 * 60 * 60_000);
      for (const name of [open, openWork]) utimesSync(join(folder, name), before, before);

      active = async () => {
        throw new Error("database gone");
      };
      await expect(pass()).rejects.toThrow(/database gone/);
      expect(left()).toEqual(["notes", ended, work, open, openWork].sort());

      active = async () => ["open"];
      await pass();
      expect(left()).toEqual(["notes", open, openWork].sort());

      // A ticket that begins its join while the pass asks keeps its copy.
      const late = copy("late");
      make(ended);
      active = async () => {
        make(late);
        return ["open"];
      };
      await pass();
      expect(left()).toEqual(["notes", open, openWork, late].sort());

      active = async () => ["open", "late"];
      const [stuck, other] = [copy("stuck"), copy("other")];
      make(stuck, other);
      let failures = 2;
      const retrying = endedCopies({
        ...options,
        remove: async (path: string) => {
          if (path.endsWith(stuck) && failures-- > 0) throw new Error(`secret ${path}`);
          await rm(path, { recursive: true, force: true });
        },
      });
      expect(lines).toEqual([]);
      await retrying();
      expect(left()).toEqual(["notes", open, openWork, late, stuck].sort());
      await retrying();
      expect(left()).toEqual(["notes", open, openWork, late, stuck].sort());
      await retrying();
      expect(left()).toEqual(["notes", open, openWork, late].sort());
      expect(lines).toEqual([`Cannot remove the joined copy ${stuck}. Will retry.`]);
    } finally {
      rmSync(dataRoot, { recursive: true, force: true });
    }
  });

  // Joined mirrors stay private to the project and cleanup must not remove another attempt's copy.
  it("joins in the project folder and reports every clash without deleting live copies", async () => {
    const dataRoot = mkdtempSync(join(tmpdir(), "clash-"));
    try {
      const folder = join(dataRoot, ids.projectId, "joined");
      for (const name of ["keep", "expired"]) mkdirSync(join(folder, name), { recursive: true });
      const lines: string[] = [];
      const result = await joinChange(
        {
          dataRoot,
          projectId: ids.projectId,
          repository: { repoId: "repo", baseRef: "main" },
          files: { put: async () => expect.unreachable() },
          scanner: { scan: async () => expect.unreachable() },
          report: (line) => lines.push(line),
          updateSource: async () => ({ ok: true, value: { repository: "repo", baseRevision: "new" } }),
        },
        {
          branch: "work",
          itemId: "item",
          from: "head",
          baseRevision: "base",
          headRevision: "head",
          latestBase: "old",
          mirrorPath: "mirror",
          pushed: true,
          labels: { sensitive: false, untrusted: false, sSources: [], uSources: [] },
          protectedPaths: ["private"],
        },
        ["expired"],
        async (_, request) => {
          expect(request.mirrorPath.startsWith(join(folder, "item."))).toBe(true);
          expect(request.workPath).toBe(`${request.mirrorPath}.work`);
          expect(request).toMatchObject({ pushed: true, main: { revision: "new" }, protectedPaths: ["private"] });
          return { variant: "clash", files: ["one", "two"] };
        },
      );
      expect(result).toMatchObject({ variant: "refused", files: ["one", "two"] });
      expect(lines[0]).toContain('"one", "two"');
      expect(readdirSync(folder)).toEqual(["keep"]);
    } finally {
      rmSync(dataRoot, { recursive: true, force: true });
    }
  });
});
