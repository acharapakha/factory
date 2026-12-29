import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { emptyTree, skillMd, validTree } from "./support/tree.ts";

const cli = join(import.meta.dirname, "..", "src", "cli.ts");

function run(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const done = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  return { status: done.status, stdout: done.stdout, stderr: done.stderr };
}

// Why: the CI step relies on exit 0 for a clean repo and on the output saying what was looked at.
test("a valid tree exits 0 and reports what was verified", () => {
  const done = run("--root", validTree().root);
  expect(done).toStrictEqual({
    status: 0,
    stdout: "agents-layout ok (2 skills, 1 shared files verified)\n",
    stderr: "",
  });
});

// Why: a repo with no .agents folder yet is clean, and the line must show nothing was there to check.
test("a root with no folders exits 0 and says so", () => {
  const done = run("--root", emptyTree().root);
  expect(done).toStrictEqual({
    status: 0,
    stdout: "agents-layout ok (0 skills, 0 shared files verified; no .agents folder, no .claude folder)\n",
    stderr: "",
  });
});

// Why: a duplicate real copy under .claude must turn the check red, with a one-line finding that says how to fix it.
test("a duplicate real copy exits 1 with one line per finding", () => {
  const tree = validTree();
  tree.file(".claude/skills/copy/SKILL.md", skillMd("copy"));
  const done = run("--root", tree.root);
  expect(done.status).toBe(1);
  expect(done.stderr).toBe("");
  expect(done.stdout, "one finding line and nothing else").toMatch(
    /^agents-layout duplicate-real-copy \.claude\/skills\/copy: .+\. .+\.\n$/,
  );
});

// Why: the link rule is on in the CLI, since Claude reads only .claude.
test("a skill without its .claude link exits 1", () => {
  const tree = emptyTree();
  tree.file(".agents/skills/solo/SKILL.md", skillMd("solo"));
  const done = run("--root", tree.root);
  expect(done.status).toBe(1);
  expect(done.stdout).toMatch(/^agents-layout missing-symlink \.agents\/skills\/solo: /);
});

// Why: the scope flag opens the user-only allowance and nothing else.
test("--scope user allows user-only Claude state", () => {
  const tree = validTree();
  tree.file(".claude/skills/synced/note.md");
  expect(run("--root", tree.root).status).toBe(1);
  expect(run("--root", tree.root, "--scope", "user").status).toBe(0);
});

// Why: a check that could not run must not pass: bad arguments and an unusable root both fail closed.
test("bad arguments and an unusable root exit non-zero without a pass line", () => {
  for (const args of [["--bogus"], ["--root"], ["--scope", "other"], ["--root", join(emptyTree().root, "missing")]]) {
    const done = run(...args);
    expect(done.status, args.join(" ")).not.toBe(0);
    expect(done.stdout, args.join(" ")).toBe("");
    expect(done.stderr, args.join(" ")).toMatch(/^agents-layout: /);
  }
});
