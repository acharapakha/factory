import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { keepReturnedChange } from "../src/bindings/return-work.ts";

test.each([
  { included: true, newerBase: false },
  { included: false, newerBase: false },
  { included: true, newerBase: true },
])("verifies the target ancestry and staged edits (%j)", async ({ included, newerBase }) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "factory-return-")));
  const folder = join(root, "owner");
  const base = "a".repeat(40);
  const tree = "b".repeat(40);
  const head = "c".repeat(40);
  try {
    await mkdir(join(folder, ".git"), { recursive: true });
    const index = join(folder, ".git", "index");
    await writeFile(index, "owner index");
    let sealed = false;
    const returned = keepReturnedChange(
      join(root, "returned"),
      "item",
      folder,
      base,
      async (args, env) => {
        switch (args[8]) {
          case "ls-remote":
            return `${head}\tHEAD\n`;
          case "merge-base":
            return args[9] === "--all" && newerBase ? head : base;
          case "write-tree":
            return tree;
          case "diff": {
            expect(env.GIT_INDEX_FILE).toBeDefined();
            expect(env.GIT_INDEX_FILE).not.toBe(index);
            expect(await readFile(env.GIT_INDEX_FILE ?? "", "utf8")).toBe("owner index");
            return args.at(-1) === head ? "staged\0" : included ? "working-only\0" : "staged\0working-only\0";
          }
          case "rev-parse":
            return "d".repeat(40);
          case "commit-tree":
            expect(args.slice(9, 12)).toEqual([tree, "-p", base]);
            sealed = true;
            return head;
          default:
            return "";
        }
      },
      async () => base,
      "command",
      async (target) => {
        await mkdir(join(target, ".git"));
        return ok(undefined);
      },
    );
    if (newerBase) await expect(returned).rejects.toThrow("The folder and target no longer meet at the takeover base");
    else if (included) await expect(returned).resolves.toMatchObject({ headRevision: head });
    else await expect(returned).rejects.toThrow("Reconcile the staged edits missing from the working files");
    expect(sealed).toBe(included && !newerBase);
    expect(await readFile(index, "utf8")).toBe("owner index");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
