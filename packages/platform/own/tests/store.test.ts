import { expect, onTestFinished, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listOwn, undoOwn } from "@acharapakha/factory-platform/own";

// Why: undo must never give back a connector approval that the owner withdrew.
test("undoOwn refuses a change to accepted.yaml alone and leaves history clean", async () => {
  const root = mkdtempSync(join(tmpdir(), "own-store-"));
  onTestFinished(() => rmSync(root, { force: true, recursive: true }));
  const file = join(root, "accepted.yaml");
  let head = "";
  let staged = false;
  let committed = false;
  const git: NonNullable<Parameters<typeof listOwn>[1]> = async (_root, [command, ...args]) => {
    let code = 0;
    let stdout = "";
    switch (command) {
      case "init":
        writeFileSync(join(root, ".git", "HEAD"), "ref: refs/heads/main");
        break;
      case "add":
        staged = existsSync(file);
        break;
      case "ls-files":
        stdout = staged ? (args.includes("--stage") ? "100644 accepted.yaml\0" : "accepted.yaml\0") : "";
        break;
      case "rev-parse":
        stdout = head;
        code = head ? 0 : 1;
        break;
      case "diff":
        code = staged === committed ? 0 : 1;
        break;
      case "commit":
        head = staged ? "a".repeat(40) : "b".repeat(40);
        committed = staged;
        break;
      case "merge-base":
        break;
      case "diff-tree":
        stdout = args.includes(":(icase)accepted.yaml") ? "accepted.yaml" : "";
        break;
      case "status":
        stdout = staged === committed && staged === existsSync(file) ? "" : "M accepted.yaml";
        break;
      default:
        throw new Error(`Unexpected Git command: ${command}`);
    }
    return { code, stdout, bytes: Buffer.from(stdout) };
  };

  writeFileSync(file, `tracker: sha256:${"f".repeat(64)}\n`);
  await listOwn(root, git);
  rmSync(file);
  await listOwn(root, git);
  const withdrawn = head;
  expect(withdrawn).toBe("b".repeat(40));
  await expect(undoOwn(root, withdrawn, git)).rejects.toThrow(/^A change to accepted\.yaml alone cannot be undone\.$/);
  expect(existsSync(file)).toBe(false);
  expect(head).toBe(withdrawn);
  expect((await git(root, ["status", "--porcelain"])).stdout).toBe("");
});
