import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { acceptedOwn, acceptOwn, addOwn, listOwn, readOwnToolText, runOwnTool } from "../src/index.ts";

async function tool(t: TestContext, command: string[], input: object = { type: "object" }) {
  const root = await mkdtemp(join(tmpdir(), "factory-own-tools-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await addOwn(root, {
    kind: "tool",
    name: "wiki",
    why: "Read a page",
    files: [
      { path: "tool.yaml", bytes: JSON.stringify({ description: "Read a page", command, input }) },
      { path: "page.txt", bytes: "A page" },
    ],
  });
  const [entry] = await listOwn(root);
  assert.ok(entry);
  return {
    root,
    call: (input: Record<string, unknown>, name = "wiki") => runOwnTool(root, { name, input }),
    accept: () => acceptOwn(root, "wiki", entry.digest, "tool"),
  };
}

test("only an accepted tool receives validated input with its files and a minimal environment", async (t) => {
  const { root, accept, call } = await tool(
    t,
    [
      process.execPath,
      "-e",
      `
      const fs = require("node:fs");
      const { page } = JSON.parse(fs.readFileSync(0, "utf8"));
      process.stdout.write(JSON.stringify([fs.readFileSync(page, "utf8"), Object.keys(process.env).sort()]));
    `,
    ],
    { type: "object", properties: { page: { type: "string" } }, required: ["page"], additionalProperties: false },
  );
  assert.deepEqual((await acceptedOwn(root, "tool")).waiting, ["wiki"]);
  assert.equal(await readOwnToolText(root), undefined);
  assert.deepEqual(await call({ page: "page.txt" }), { ok: false, error: "unaccepted" });
  assert.equal(await accept(), true);
  const rules = await readOwnToolText(root);
  assert.match(rules ?? "", /"name":"wiki","description":"Read a page","input":\{/);
  assert.doesNotMatch(rules ?? "", /command/);
  assert.deepEqual(await call({}, "../wiki"), { ok: false, error: "unaccepted" });
  assert.deepEqual(await call({ page: true }), { ok: false, error: "wrong_input" });
  assert.deepEqual(await call({ page: "page.txt" }), { ok: true, value: { text: '["A page",["HOME","PATH"]]' } });
});

test("a linked skill folder leaves accepted tool text available", async (t) => {
  const { root, accept } = await tool(t, ["wiki"]);
  assert.ok(await accept());
  const skill = join(root, "skills", "notes");
  await mkdir(skill, { recursive: true });
  await writeFile(join(skill, "SKILL.md"), "Take notes.");
  await symlink(skill, join(root, "skills", "linked"));
  assert.match((await readOwnToolText(root)) ?? "", /"name":"wiki"/);
});

test("a skill with more than 64 files leaves accepted tool text available", async (t) => {
  const { root, accept } = await tool(t, ["wiki"]);
  assert.ok(await accept());
  const skill = join(root, "skills", "notes");
  await mkdir(skill, { recursive: true });
  await writeFile(join(skill, "SKILL.md"), "Take notes.");
  for (let i = 0; i < 64; i++) await writeFile(join(skill, `${i}.txt`), "");
  assert.match((await readOwnToolText(root)) ?? "", /"name":"wiki"/);
});

// Why: sessions start side by side, and each once made and removed the Git folder under the other's lock.
test("sessions that start together in an own folder with only skills don't refuse each other", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "own-skills-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "skills", "notes"), { recursive: true });
  await writeFile(join(root, "skills", "notes", "SKILL.md"), "Take notes.");
  for (const text of await Promise.all(Array.from({ length: 8 }, () => readOwnToolText(root)))) assert.ok(!text);
  assert.equal(existsSync(join(root, ".git")), false);
});

test("reading accepted tool text refuses a link inside tools", async (t) => {
  const { root, accept } = await tool(t, ["wiki"]);
  assert.ok(await accept());
  await symlink("wiki", join(root, "tools", "linked"));
  await assert.rejects(readOwnToolText(root), /Symbolic links/);
});

// Why: runs start side by side and call tools meanwhile, and a start that is refused ends its run for good.
test("starting runs and tool calls at the same time don't refuse each other", async (t) => {
  const { root, accept, call } = await tool(t, [process.execPath, "-e", 'process.stdout.write("done")']);
  assert.ok(await accept());
  const [first, second, ...calls] = await Promise.all([
    readOwnToolText(root),
    readOwnToolText(root),
    call({}),
    call({}),
  ]);
  assert.match(first ?? "", /"name":"wiki"/);
  assert.equal(second, first);
  assert.deepEqual(calls, Array(2).fill({ ok: true, value: { text: "done" } }));
});

test("exit failures and excess output withhold all process text", async (t) => {
  const exit = await tool(t, [process.execPath, "-e", 'console.log("partial"); process.exit(3)']);
  const large = await tool(t, [process.execPath, "-e", 'process.stdout.write("x".repeat(256 * 1024 + 1))']);
  assert.ok(await exit.accept());
  assert.ok(await large.accept());
  assert.deepEqual(await exit.call({}), { ok: false, error: "command_failed" });
  assert.deepEqual(await large.call({}), { ok: false, error: "output_limit" });
});

test("the 60 second limit kills the command and its process group", { timeout: 10_000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "factory-own-timeout-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const ready = join(folder, "ready");
  const escaped = join(folder, "escaped");
  const { call, accept } = await tool(t, [
    "/bin/sh",
    "-c",
    'touch "$1"; (sleep 1; touch "$2") & wait',
    "wiki",
    ready,
    escaped,
  ]);
  assert.ok(await accept());
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const result = call({});
  for (let i = 0; i < 250 && !existsSync(ready); i++) await delay(10);
  assert.ok(existsSync(ready));
  t.mock.timers.tick(60_000);
  assert.deepEqual(await result, { ok: false, error: "deadline" });
  await delay(1100);
  assert.equal(existsSync(escaped), false);
});
