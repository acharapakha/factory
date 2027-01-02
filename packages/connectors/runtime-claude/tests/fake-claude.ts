// A stand-in for the Claude program: `node fake-claude.ts <control file> <the program's own arguments>`.

import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Control, Launch } from "./fake.ts";
import { play } from "./play.ts";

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
if (!args.includes("--mcp-config") && args.includes("--input-format")) {
  for await (const _ of process.stdin);
  process.stdout.write(
    '{"type":"control_response","response":{"subtype":"success","request_id":"usage","response":{"subscription_type":null,"rate_limits_available":false,"rate_limits":null,"behaviors":null}}}\n',
  );
  process.exit(0);
}

// The one short question of the host, which only this switch marks. A session gets its rules in a file. One that can go
// on is answered in the form of a session's result, and once it goes on, it is for the handoff.
if (args.includes("--system-prompt")) {
  for await (const _ of process.stdin);
  const result = args.includes("--resume")
    ? '{"typeOfWork":"question","result":"done","smooth":"yes"}'
    : '{"extra":false}';
  const session_id = "00000000-0000-4000-8000-000000000001";
  const ended = { type: "result", subtype: "success", is_error: false, usage: { output_tokens: 3 } };
  process.stdout.write(args.includes("json") ? JSON.stringify({ ...ended, result, session_id }) : result);
  process.exit(0);
}

const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const read = (path: string): string => (existsSync(path) ? readFileSync(path, "utf8") : "");

type Server = { type?: string; url?: string; headers?: Record<string, string>; command?: string; args?: string[] };
const configured: Record<string, Server> = JSON.parse(read(option("--mcp-config") ?? "")).mcpServers;

async function stdin(): Promise<string> {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

async function hold(interrupt?: () => Promise<void>) {
  if (interrupt) process.on("SIGINT", () => void interrupt().then(() => process.exit(0)));
  await delay(60_000);
  return 0;
}

function subprocess(scenario: string) {
  switch (scenario) {
    // A process outside the group that keeps the output open.
    case "escapes": {
      const child = spawn("/bin/sleep", ["60"], { stdio: ["ignore", "inherit", "ignore"], detached: true });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      child.unref();
      return;
    }
    // Ignores interrupts and has a child that does the same.
    case "stubborn": {
      process.on("SIGINT", () => {});
      const child = spawn("/bin/sh", ["-c", "trap '' INT TERM; while :; do sleep 1; done"], { stdio: "inherit" });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      return;
    }
    case "leaves_child": {
      const child = spawn("/bin/sh", ["-c", "while :; do sleep 1; done"], { stdio: "inherit" });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      return;
    }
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

process.exit(await play(control, args, process.stdout, hold, subprocess));
