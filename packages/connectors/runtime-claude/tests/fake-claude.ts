// A stand-in for the Claude program: `node fake-claude.ts <control file> <the program's own arguments>`.

import { spawn } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Control, Launch } from "./fake.ts";

const [controlFile = "", ...args] = process.argv.slice(2);
const control: Control = JSON.parse(readFileSync(controlFile, "utf8"));
const leaks = (name: string): boolean => control.leaks.includes(name);
const env = process.env;

if (args[0] === "--version") {
  if (leaks("versionHangs")) {
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => {});
    appendFileSync(`${controlFile}.children`, `${process.pid}\n`);
    await delay(60_000);
  }
  console.log(`${control.version} (Claude Code)`);
  process.exit(0);
}

// Nothing to read in it, as in a program that shows no plan. The tests of the reading bring their own answers.
if (args[1] === "/usage") {
  process.stdout.write('{"result":""}');
  process.exit(0);
}

// The one short question of the host, which only this switch marks. A session gets its rules in a file.
if (args.includes("--system-prompt")) {
  for await (const _ of process.stdin);
  process.stdout.write('{"extra":false}');
  process.exit(0);
}

const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const read = (path: string): string => (existsSync(path) ? readFileSync(path, "utf8") : "");
const session = option("--session-id") ?? option("--resume") ?? "none";

type Server = { type?: string; url?: string; headers?: Record<string, string>; command?: string; args?: string[] };
const configured: Record<string, Server> = JSON.parse(read(option("--mcp-config") ?? "")).mcpServers;

const write = (text: string | Uint8Array) => new Promise<void>((done) => process.stdout.write(text, () => done()));
const line = (value: object) => write(`${JSON.stringify(value).replaceAll("{{session}}", session)}\n`);

async function stdin(): Promise<string> {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

function recorded(name: string): Record<string, unknown>[] {
  const text = readFileSync(join(import.meta.dirname, "recordings", `${name}.jsonl`), "utf8");
  return text
    .trimEnd()
    .split("\n")
    .map((entry) => JSON.parse(entry));
}

async function play(): Promise<number> {
  const { scenario, version } = control;
  const [init, call, answer, , text, result] = recorded("start");
  const start = { ...init, claude_code_version: version };
  const other = (frame: object | undefined, id: string) =>
    JSON.parse(JSON.stringify(frame).replaceAll("call_1", id)) as Record<string, unknown>;
  const said = (words: string) => ({
    ...text,
    message: { role: "assistant", content: [{ type: "text", text: words }] },
  });
  const replied = (id: string, content: string) => ({
    ...answer,
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: true }] },
  });
  const complete = [start, said("h\u00e9llo \u{1f642}"), call, answer, result];
  const frames = async (list: readonly (object | undefined)[]) => {
    for (const frame of list) if (frame !== undefined) await line(frame);
  };
  const hold = async () => {
    await delay(60_000);
    return 0;
  };
  if (existsSync(join(import.meta.dirname, "recordings", `${scenario}.jsonl`))) {
    const list = recorded(scenario);
    const exit = list.pop()?.exit;
    await frames(list.map((frame) => (frame.subtype === "init" ? { ...frame, claude_code_version: version } : frame)));
    return Number(exit);
  }
  switch (scenario) {
    case "completed":
      await frames(complete);
      return 0;
    case "completed_split":
      for (const frame of complete)
        for (const byte of Buffer.from(`${JSON.stringify(frame).replaceAll("{{session}}", session)}\n`)) {
          await write(Uint8Array.of(byte));
          await new Promise((next) => setImmediate(next));
        }
      return 0;
    case "duplicate_result":
      await frames([...complete, result]);
      return 0;
    case "wrong_session":
      await frames([{ ...start, session_id: "00000000-0000-4000-8000-000000000000" }, result]);
      return 0;
    case "unpaired_tool":
      await frames([start, answer, result]);
      return 0;
    case "deceptive_text":
      await frames([start, said(control.text ?? ""), call, answer, result]);
      return 0;
    case "unknown_frame":
      await frames([start, control.frame ?? { type: "mystery" }, result]);
      return 0;
    case "truncated":
      await frames([start, text]);
      return 0;
    case "mixed_tools":
      await frames([
        ...[start, other(call, "a"), other(answer, "a")],
        ...[other(call, "b"), replied("b", "Permission to use mcp__factory__record_evidence has been denied because")],
        ...[other(call, "c"), replied("c", "failed"), result],
      ]);
      return 0;
    case "bad_utf8":
      await line(start);
      await write(Buffer.from(`${JSON.stringify(said("?"))}\n`.replace("?", "\xff"), "latin1"));
      await line(result ?? {});
      return 0;
    case "failed_exit":
      await frames(complete);
      return 1;
    case "open_call":
      await frames([start, call, result]);
      return 0;
    case "override":
      await frames([{ ...start, ...control.init }, result]);
      return 0;
    case "result_override":
      await frames([
        start,
        ...(control.frames ?? []),
        { ...result, ...control.result },
        ...(control.afterResult ?? []),
      ]);
      return control.exit ?? 0;
    // Ends only when it is told to, and then with exit code 0.
    case "lingers":
      process.on("SIGINT", () => process.exit(0));
      await frames(complete);
      return hold();
    case "host_tool": {
      const own = { ...call, message: { role: "assistant", content: [{ type: "tool_use", id: "x", name: "Read" }] } };
      const said = { type: "tool_result", tool_use_id: "x", content: control.text, is_error: control.failed === true };
      const reply = control.text === undefined ? [] : [{ ...answer, message: { role: "user", content: [said] } }];
      await frames([start, own, ...reply, result]);
      return 0;
    }
    case "other_session":
      await frames([start, { ...text, session_id: "00000000-0000-4000-8000-000000000000" }, result]);
      return 0;
    case "strange_error":
      await frames([start, { ...text, error: "x", message: { content: [{ type: "mystery" }] } }, result]);
      return 0;
    // One byte more than a frame may have, with its line end in the same write.
    case "long_frame": {
      await line(start);
      const short = JSON.stringify(text).replaceAll("{{session}}", session);
      await write(`${short}${" ".repeat(16 * 1024 * 1024 + 1 - short.length)}\n`);
      await line(result ?? {});
      return 0;
    }
    // A process outside the group that keeps the output open.
    case "escapes": {
      const child = spawn("/bin/sleep", ["60"], { stdio: ["ignore", "inherit", "ignore"], detached: true });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      child.unref();
      await frames(complete);
      return 0;
    }
    // Leaves a folder that can't be emptied.
    case "locks": {
      mkdirSync("../a-locked");
      writeFileSync("../a-locked/file", "");
      chmodSync("../a-locked", 0o500);
      await frames(complete);
      return 0;
    }
    // Answers an interrupt as the real program does: a failed result and exit code 0.
    case "hold": {
      process.on("SIGINT", () => {
        void frames(recorded("stop").slice(-3, -1)).then(() => process.exit(0));
      });
      await line(start);
      return hold();
    }
    // Ignores interrupts and has a child that does the same.
    case "stubborn": {
      process.on("SIGINT", () => {});
      const child = spawn("/bin/sh", ["-c", "trap '' INT TERM; while :; do sleep 1; done"], { stdio: "inherit" });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      await line(start);
      return hold();
    }
    case "leaves_child": {
      const child = spawn("/bin/sh", ["-c", "while :; do sleep 1; done"], { stdio: "inherit" });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      await frames(complete);
      return 0;
    }
    case "launch_blocked":
      return hold();
    default:
      throw new Error(`no scenario ${scenario}`);
  }
}

const input = await stdin();
const folder = dirname(option("--mcp-config") ?? "");
const launch: Launch = {
  pid: process.pid,
  args,
  env: { ...env },
  cwd: process.cwd(),
  input,
  folder,
  configured,
};
appendFileSync(`${controlFile}.launches`, `${JSON.stringify(launch)}\n`);

process.exit(await play());
