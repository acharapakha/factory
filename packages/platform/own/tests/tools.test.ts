import { afterEach, expect, jest, onTestFinished, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { acceptedOwn, acceptOwn, addOwn, listOwn, readOwnToolText, runOwnTool } from "../src/index.ts";

afterEach(() => {
  jest.useRealTimers();
});

async function tool(command: string[], input: object = { type: "object" }) {
  const root = await mkdtemp(join(tmpdir(), "factory-own-tools-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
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
  if (!entry) expect.unreachable();
  return {
    root,
    call: (input: Record<string, unknown>, name = "wiki") => runOwnTool(root, { name, input }),
    accept: () => acceptOwn(root, "wiki", entry.digest, "tool"),
  };
}

test("only an accepted tool receives validated input with its files and a minimal environment", async () => {
  const { root, accept, call } = await tool(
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
  expect((await acceptedOwn(root, "tool")).waiting).toStrictEqual(["wiki"]);
  expect(await readOwnToolText(root)).toBe(undefined);
  expect(await call({ page: "page.txt" })).toStrictEqual({ ok: false, error: "unaccepted" });
  expect(await accept()).toBe(true);
  const rules = await readOwnToolText(root);
  expect(rules ?? "").toMatch(/"name":"wiki","description":"Read a page","input":\{/);
  expect(rules ?? "").not.toMatch(/command/);
  expect(await call({}, "../wiki")).toStrictEqual({ ok: false, error: "unaccepted" });
  expect(await call({ page: true })).toStrictEqual({ ok: false, error: "wrong_input" });
  expect(await call({ page: "page.txt" })).toStrictEqual({ ok: true, value: { text: '["A page",["HOME","PATH"]]' } });
});

test("a linked skill folder leaves accepted tool text available", async () => {
  const { root, accept } = await tool(["wiki"]);
  if (!(await accept())) expect.unreachable();
  const skill = join(root, "skills", "notes");
  await mkdir(skill, { recursive: true });
  await writeFile(join(skill, "SKILL.md"), "Take notes.");
  await symlink(skill, join(root, "skills", "linked"));
  expect((await readOwnToolText(root)) ?? "").toMatch(/"name":"wiki"/);
});

test("a skill with more than 64 files leaves accepted tool text available", async () => {
  const { root, accept } = await tool(["wiki"]);
  if (!(await accept())) expect.unreachable();
  const skill = join(root, "skills", "notes");
  await mkdir(skill, { recursive: true });
  await writeFile(join(skill, "SKILL.md"), "Take notes.");
  for (let i = 0; i < 64; i++) await writeFile(join(skill, `${i}.txt`), "");
  expect((await readOwnToolText(root)) ?? "").toMatch(/"name":"wiki"/);
});

// Why: sessions start side by side, and each once made and removed the Git folder under the other's lock.
test("sessions that start together in an own folder with only skills don't refuse each other", async () => {
  const root = await mkdtemp(join(tmpdir(), "own-skills-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "skills", "notes"), { recursive: true });
  await writeFile(join(root, "skills", "notes", "SKILL.md"), "Take notes.");
  for (const text of await Promise.all(Array.from({ length: 8 }, () => readOwnToolText(root))))
    if (text) expect.unreachable();
  expect(existsSync(join(root, ".git"))).toBe(false);
});

test("reading accepted tool text refuses a link inside tools", async () => {
  const { root, accept } = await tool(["wiki"]);
  if (!(await accept())) expect.unreachable();
  await symlink("wiki", join(root, "tools", "linked"));
  await expect(readOwnToolText(root)).rejects.toThrow(/Symbolic links/);
});

// Why: runs start side by side and call tools meanwhile, and a start that is refused ends its run for good.
test("starting runs and tool calls at the same time don't refuse each other", async () => {
  const { root, accept, call } = await tool([process.execPath, "-e", 'process.stdout.write("done")']);
  if (!(await accept())) expect.unreachable();
  const [first, second, ...calls] = await Promise.all([
    readOwnToolText(root),
    readOwnToolText(root),
    call({}),
    call({}),
  ]);
  expect(first ?? "").toMatch(/"name":"wiki"/);
  if (second !== first) expect.unreachable();
  expect<unknown>(calls).toStrictEqual(Array(2).fill({ ok: true, value: { text: "done" } }));
});

test("exit failures and excess output withhold all process text", async () => {
  const exit = await tool([process.execPath, "-e", 'console.log("partial"); process.exit(3)']);
  const large = await tool([process.execPath, "-e", 'process.stdout.write("x".repeat(256 * 1024 + 1))']);
  if (!(await exit.accept())) expect.unreachable();
  if (!(await large.accept())) expect.unreachable();
  expect(await exit.call({})).toStrictEqual({ ok: false, error: "command_failed" });
  expect(await large.call({})).toStrictEqual({ ok: false, error: "output_limit" });
});

test("the 60 second limit kills the command and its process group", async () => {
  const folder = await mkdtemp(join(tmpdir(), "factory-own-timeout-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const ready = join(folder, "ready");
  const escaped = join(folder, "escaped");
  const { call, accept } = await tool([
    "/bin/sh",
    "-c",
    'touch "$1"; (sleep 1; touch "$2") & wait',
    "wiki",
    ready,
    escaped,
  ]);
  if (!(await accept())) expect.unreachable();
  jest.useFakeTimers();
  const result = call({});
  for (let i = 0; i < 250 && !existsSync(ready); i++) await delay(10);
  if (!existsSync(ready)) expect.unreachable();
  jest.advanceTimersByTime(60_000);
  expect(await result).toStrictEqual({ ok: false, error: "deadline" });
  await delay(1100);
  expect(existsSync(escaped)).toBe(false);
}, 10_000);
