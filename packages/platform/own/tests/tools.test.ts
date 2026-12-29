import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";
import {
  acceptedOwn,
  acceptOwn,
  addOwn,
  listOwn,
  readOwnToolText,
  runOwnTool,
} from "@acharapakha/factory-platform/own";
import { git } from "./repository.ts";

const spawn: NonNullable<Parameters<typeof runOwnTool>[3]> = (program, args, cwd, env) => {
  const events = new EventEmitter();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let code = 0;
  let killed = false;
  const stdin = new Writable({
    write(chunk: Buffer, _encoding, done) {
      expect(program).toBe("wiki");
      switch (args[0]) {
        case "read": {
          const { page }: { page: string } = JSON.parse(chunk.toString("utf8"));
          stdout.write(JSON.stringify([readFileSync(join(cwd, page), "utf8"), Object.keys(env).sort()]));
          break;
        }
        case "fail":
          stdout.write("partial");
          code = 3;
          break;
        case "large":
          stdout.write("x".repeat(256 * 1024 + 1));
          break;
        default:
          stdout.write("done");
      }
      done();
      queueMicrotask(() => {
        events.emit("exit", code);
        events.emit("close", killed ? null : code);
      });
    },
  });
  return {
    stdin,
    stdout,
    stderr,
    on: events.on.bind(events),
    once: events.once.bind(events),
    killGroup() {
      killed = true;
    },
  };
};

async function tool(root: string, command: string[], input: object = { type: "object" }) {
  await addOwn(
    root,
    {
      kind: "tool",
      name: "wiki",
      why: "Read a page",
      files: [
        { path: "tool.yaml", bytes: JSON.stringify({ description: "Read a page", command, input }) },
        { path: "page.txt", bytes: "A page" },
      ],
    },
    git,
  );
  const [entry] = await listOwn(root, git);
  if (!entry) expect.unreachable();
  return {
    root,
    call: (input: Record<string, unknown>, name = "wiki") => runOwnTool(root, { name, input }, undefined, spawn, git),
    accept: () => acceptOwn(root, "wiki", entry.digest, "tool", git),
  };
}

describe("tools", () => {
  let directory: string;
  const additionalRoots: string[] = [];
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "factory-own-tools-"));
  });
  afterEach(async () => {
    try {
      for (const root of additionalRoots.splice(0).reverse()) await rm(root, { recursive: true, force: true });
    } finally {
      if (directory !== undefined) await rm(directory, { recursive: true, force: true });
    }
  });

  it("only an accepted tool receives validated input with its files and a minimal environment", async () => {
    const { root, accept, call } = await tool(directory, ["wiki", "read"], {
      type: "object",
      properties: { page: { type: "string" } },
      required: ["page"],
      additionalProperties: false,
    });
    expect((await acceptedOwn(root, "tool", git)).waiting).toStrictEqual(["wiki"]);
    expect(await readOwnToolText(root, git)).toBe(undefined);
    expect(await call({ page: "page.txt" })).toStrictEqual({ ok: false, error: "unaccepted" });
    expect(await accept()).toBe(true);
    const rules = await readOwnToolText(root, git);
    expect(rules ?? "").toMatch(/"name":"wiki","description":"Read a page","input":\{/);
    expect(rules ?? "").not.toMatch(/command/);
    expect(await call({}, "../wiki")).toStrictEqual({ ok: false, error: "unaccepted" });
    expect(await call({ page: true })).toStrictEqual({ ok: false, error: "wrong_input" });
    expect(await call({ page: "page.txt" })).toStrictEqual({ ok: true, value: { text: '["A page",["HOME","PATH"]]' } });
  });

  it("a linked skill folder leaves accepted tool text available", async () => {
    const { root, accept } = await tool(directory, ["wiki"]);
    if (!(await accept())) expect.unreachable();
    const skill = join(root, "skills", "notes");
    await mkdir(skill, { recursive: true });
    await writeFile(join(skill, "SKILL.md"), "Take notes.");
    await symlink(skill, join(root, "skills", "linked"));
    expect((await readOwnToolText(root, git)) ?? "").toMatch(/"name":"wiki"/);
  });

  it("a skill with more than 64 files leaves accepted tool text available", async () => {
    const { root, accept } = await tool(directory, ["wiki"]);
    if (!(await accept())) expect.unreachable();
    const skill = join(root, "skills", "notes");
    await mkdir(skill, { recursive: true });
    await writeFile(join(skill, "SKILL.md"), "Take notes.");
    for (let i = 0; i < 64; i++) await writeFile(join(skill, `${i}.txt`), "");
    expect((await readOwnToolText(root, git)) ?? "").toMatch(/"name":"wiki"/);
  });

  // Why: sessions start side by side, and each once made and removed the Git folder under the other's lock.
  it("sessions that start together in an own folder with only skills don't refuse each other", async () => {
    const root = directory;
    await mkdir(join(root, "skills", "notes"), { recursive: true });
    await writeFile(join(root, "skills", "notes", "SKILL.md"), "Take notes.");
    for (const text of await Promise.all(Array.from({ length: 8 }, () => readOwnToolText(root, git))))
      if (text) expect.unreachable();
    expect(existsSync(join(root, ".git"))).toBe(false);
  });

  it("reading accepted tool text refuses a link inside tools", async () => {
    const { root, accept } = await tool(directory, ["wiki"]);
    if (!(await accept())) expect.unreachable();
    await symlink("wiki", join(root, "tools", "linked"));
    await expect(readOwnToolText(root, git)).rejects.toThrow(/Symbolic links/);
  });

  // Why: runs start side by side and call tools meanwhile, and a start that is refused ends its run for good.
  it("starting runs and tool calls at the same time don't refuse each other", async () => {
    const { root, accept, call } = await tool(directory, ["wiki", "done"]);
    if (!(await accept())) expect.unreachable();
    const [first, second, ...calls] = await Promise.all([
      readOwnToolText(root, git),
      readOwnToolText(root, git),
      call({}),
      call({}),
    ]);
    expect(first ?? "").toMatch(/"name":"wiki"/);
    if (second !== first) expect.unreachable();
    expect<unknown>(calls).toStrictEqual(Array(2).fill({ ok: true, value: { text: "done" } }));
  });

  it("exit failures and excess output withhold all process text", async () => {
    const exit = await tool(directory, ["wiki", "fail"]);
    const largeRoot = await mkdtemp(join(tmpdir(), "factory-own-tools-"));
    additionalRoots.push(largeRoot);
    const large = await tool(largeRoot, ["wiki", "large"]);
    if (!(await exit.accept())) expect.unreachable();
    if (!(await large.accept())) expect.unreachable();
    expect(await exit.call({})).toStrictEqual({ ok: false, error: "command_failed" });
    expect(await large.call({})).toStrictEqual({ ok: false, error: "output_limit" });
  });
});
