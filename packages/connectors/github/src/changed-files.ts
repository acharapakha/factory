import { isAbsolute } from "node:path";
import { type CodeHostResult, GIT_OBJECT_ID } from "@acharapakha/factory-ports/code-host";
import { objectStore } from "./git.ts";
import { type GitExec, gitRunner } from "./git-runner.ts";
import { invalid, ok, unavailable } from "./http.ts";
import { openObjects, type PublishedRange, storedObjects } from "./published.ts";

/** One file that differs between two commits. A renamed file is one removed and one added. */
export interface ChangedFile {
  readonly path: string;
  readonly change: "added" | "changed" | "removed";
  /** The texts, when they were asked for. A side that exists and has none is a link, a module, no UTF-8 or too large. */
  readonly before?: string;
  readonly after?: string;
}

const MAX_FILE = 4 * 1024 * 1024;
/** Of all texts together. */
const MAX_TEXTS = 12 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const CHANGES: Readonly<Record<string, ChangedFile["change"]>> = {
  A: "added",
  D: "removed",
  M: "changed",
  T: "changed",
};

function textOf(bytes: Buffer | undefined): string | undefined {
  try {
    return bytes && new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/**
 * The files that differ between two commits, with both texts of those that `wanted` names. It compares the commits
 * themselves, whatever lies between them. Git only reads objects here, so nothing of the change can run.
 */
export async function changedFiles(
  { mirrorPath, baseSha, headSha }: PublishedRange,
  wanted: (path: string) => boolean,
  executeGit?: GitExec,
): Promise<CodeHostResult<ChangedFile[]>> {
  if (!GIT_OBJECT_ID.test(baseSha) || !GIT_OBJECT_ID.test(headSha) || baseSha.length !== headSha.length)
    return invalid("range");
  if (!isAbsolute(mirrorPath) || mirrorPath.includes("\0")) return invalid("mirrorPath");
  const objects = await objectStore(mirrorPath);
  if (!objects) return invalid("mirrorPath");
  try {
    return await gitRunner(TIMEOUT_MS, executeGit).run(async (execute) => {
      const { whole } = await openObjects(execute, objects, headSha);
      const compare = ["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", "--no-ext-diff"];
      const parts = (await whole([...compare, baseSha, headSha, "--"])).toString("latin1").split("\0").slice(0, -1);
      if (parts.length % 2 !== 0) throw new Error("Unknown difference");
      const files = parts.flatMap((header, index) => {
        if (index % 2 !== 0) return [];
        const [, oldMode, newMode, oldId, newId, letter = ""] =
          /^:(\d{6}) (\d{6}) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])$/.exec(header) ?? [];
        const change = CHANGES[letter];
        const path = Buffer.from(parts[index + 1] ?? "", "latin1").toString("utf8");
        if (!change || !oldId || !newId || !path) throw new Error("Unknown difference");
        // Only a regular file has a text. A link's object holds a path.
        const side = (mode: string | undefined, id: string) =>
          mode?.startsWith("100") && wanted(path) ? id : undefined;
        return [{ path, change, before: side(oldMode, oldId), after: side(newMode, newId) }];
      });
      const ids = [...new Set(files.flatMap(({ before, after }) => [before, after].filter((id) => id !== undefined)))];
      const listed = (some: readonly string[]) => some.map((id) => `${id}\n`).join("");
      const sizes = (await whole(["cat-file", "--batch-check"], listed(ids))).toString("latin1").split("\n");
      let total = 0;
      const small = ids.filter((id, index) => {
        const [, found, size] = /^(\w+) blob (\d+)$/.exec(sizes[index] ?? "") ?? [];
        if (found !== id) throw new Error("Unknown object");
        const fits = Number(size) <= MAX_FILE && total + Number(size) <= MAX_TEXTS;
        if (fits) total += Number(size);
        return fits;
      });
      const blobs = storedObjects(await whole(["cat-file", "--batch"], listed(small)), small, "blob");
      const texts = new Map(small.map((id, index) => [id, textOf(blobs[index])]));
      return ok(
        files.map(({ path, change, ...sides }): ChangedFile => {
          const before = sides.before && texts.get(sides.before);
          const after = sides.after && texts.get(sides.after);
          return {
            path,
            change,
            ...(before === undefined ? {} : { before }),
            ...(after === undefined ? {} : { after }),
          };
        }),
      );
    });
  } catch {
    return unavailable("Could not read the changed files");
  }
}
