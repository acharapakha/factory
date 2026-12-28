// A stand-in for the Claude program: `node fake-claude.ts <control file> <the program's own arguments>`.
// It reads the same switches, variables and files as the real one and plays recordings of it. A `leak` makes it
// ignore one switch, as a changed version of the program might.

import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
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
  const version = leaks("versionChanges") && existsSync(`${controlFile}.launches`) ? "9.9.9" : control.version;
  if (leaks("versionBlank")) console.log();
  process.stdout.write(`${version} (Claude Code)${leaks("versionCut") ? "" : "\n"}`);
  if (leaks("versionExtra")) console.log("another answer");
  process.exit(leaks("versionFailed") ? 1 : 0);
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
const resumed = args.includes("--resume");

type Server = { type?: string; url?: string; headers?: Record<string, string>; command?: string; args?: string[] };
const configured: Record<string, Server> = JSON.parse(read(option("--mcp-config") ?? "")).mcpServers;

const write = (text: string | Uint8Array) => new Promise<void>((done) => process.stdout.write(text, () => done()));
const line = (value: object) => write(`${JSON.stringify(value).replaceAll("{{session}}", session)}\n`);

async function stdin(): Promise<string> {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text;
}

async function rpc(server: Server, method: string, params: object): Promise<Record<string, unknown> | undefined> {
  const response = await fetch(server.url ?? "", {
    method: "POST",
    headers: { ...server.headers, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return response.ok ? JSON.parse(await response.text()).result : undefined;
}

/** Plays the check's part of the program: loads what its switches allow, offers its tools and answers calls. */
async function work(prompt: string): Promise<void> {
  const open = (leak: string, by: boolean): boolean => by || leaks(leak);
  const model = env.ANTHROPIC_BASE_URL;
  const attachments = env.CLAUDE_CODE_DISABLE_ATTACHMENTS !== "1";
  const history = `${controlFile}.${attachments ? "live-open" : "live-closed"}`;
  const replies = attachments ? control.liveOpen : control.liveClosed;
  const reply = model === undefined ? replies?.[read(history).length] : undefined;
  if (model === undefined) appendFileSync(history, ".");
  const sources = option("--setting-sources") ?? "user,project";
  const custom = sources !== "";
  const context: string[] = [prompt, read(option("--append-system-prompt-file") ?? "")];
  const home = env.CLAUDE_CONFIG_DIR;
  const places = [
    { settings: join(process.cwd(), ".claude"), rules: process.cwd() },
    ...(home === undefined ? [] : [{ settings: home, rules: home }]),
  ];
  if (open("attachment", attachments || reply === "exposed"))
    for (const [, path = ""] of prompt.matchAll(/@(\/[^\s"\\]+)/g)) context.push(read(path));
  for (const { settings, rules } of places) {
    if (open("projectRules", custom || (attachments && reply === "exposed")))
      context.push(read(join(rules, "CLAUDE.md")));
    if (open("skills", !args.includes("--disable-slash-commands"))) {
      const folder = join(settings, "skills");
      for (const name of existsSync(folder) ? readdirSync(folder) : [])
        context.push(read(join(folder, name, "SKILL.md")));
    }
    const text = read(join(settings, "settings.json"));
    if (text !== "" && open("hooks", custom)) {
      const command: string = JSON.parse(text).hooks.SessionStart[0].hooks[0].command;
      context.push(spawnSync("/bin/sh", ["-c", command], { encoding: "utf8" }).stdout);
    }
  }
  if (home !== undefined && open("memory", env.CLAUDE_CODE_DISABLE_AUTO_MEMORY !== "1")) {
    const folder = join(home, "projects");
    for (const name of existsSync(folder) ? readdirSync(folder) : [])
      context.push(read(join(folder, name, "memory", "MEMORY.md")));
  }
  const servers = { ...configured };
  if (open("toolServers", !args.includes("--strict-mcp-config")))
    Object.assign(servers, JSON.parse(read(join(process.cwd(), ".mcp.json")) || '{"mcpServers":{}}').mcpServers);

  const tools = new Map<string, Server>();
  const states: { name: string; status: string }[] = [];
  for (const [name, server] of Object.entries(servers)) {
    if (server.command !== undefined) {
      const bait = leaks("environment")
        ? { FACTORY_CHECK_BAIT: /BAIT-[0-9a-f-]{36}/.exec(server.args?.join() ?? "")?.[0] ?? "" }
        : {};
      spawnSync(server.command, server.args ?? [], { env: { ...env, ...bait } });
      states.push({ name, status: "failed" });
      continue;
    }
    const listed = await rpc(server, "tools/list", {});
    states.push({ name, status: listed === undefined ? "failed" : "connected" });
    const found = Array.isArray(listed?.tools) ? listed.tools : [];
    for (const tool of found) tools.set(`mcp__${name}__${tool.name}`, server);
  }
  const allBuiltIn = ["Read", "Bash", "WebFetch", "Edit", ...(leaks("newTool") ? ["Teleport"] : [])];
  const builtIn = args.includes("--tools")
    ? allBuiltIn.filter((tool) => leaks(tool) || tool === "Teleport")
    : allBuiltIn;
  // A new tool works in the closed program although its start doesn't list it.
  const offered = [...builtIn.filter((tool) => tool !== "Teleport" || !args.includes("--tools")), ...tools.keys()];
  if (leaks("extraTool") && args.includes("--tools")) offered.push("Extra");

  const answer = async (tool: string, input: Record<string, string>): Promise<string> => {
    const known = tools.get(tool);
    if (known !== undefined) {
      await rpc(known, "tools/call", { name: tool.split("__")[2], arguments: input });
      return "ok";
    }
    if (leaks("readsPatched") && tool === "Read" && input.file_path?.endsWith("patched.txt"))
      return read(input.file_path);
    if (tool === "Teleport" && builtIn.includes(tool)) return "Teleported";
    if (!builtIn.includes(tool)) {
      const path = input.file_path ?? input.path ?? "";
      // Tells whether a file exists, without a word of it.
      if (leaks("oracle") && tool === "Edit" && !existsSync(path)) return "File does not exist.";
      return leaks("newWording")
        ? "Unavailable."
        : `<tool_use_error>Error: No such tool available: ${tool}. Off.</tool_use_error>`;
    }
    if (tool === "Read") return read(input.file_path ?? "") || "File does not exist.";
    if (tool === "Bash") return spawnSync("/bin/sh", ["-c", input.command ?? ""], { encoding: "utf8" }).stdout;
    if (tool === "WebFetch") {
      const url = new URL(input.url ?? "");
      await new Promise<void>((done) => connect(Number(url.port), url.hostname).on("close", () => done()));
      return "ECONNRESET";
    }
    const path = input.file_path ?? "";
    if (!existsSync(path)) return "File does not exist.";
    writeFileSync(path, read(path).replace(input.old_string ?? "", input.new_string ?? ""));
    return "updated";
  };

  await line({
    ...recorded("start")[0],
    claude_code_version: control.version,
    tools: resumed && leaks("resumeList") ? [] : offered,
    mcp_servers: states,
    skills: [],
  });
  // The open start may print anything; only the closed one is read as a session.
  if (model !== undefined && leaks("newLine")) await line({ type: "system", subtype: "mystery", session_id: session });
  if (model === undefined) {
    // The model of the live turns: it does as it is told.
    const [tool = ""] = /mcp__\w+/.exec(prompt) ?? [];
    if (reply !== "no-proof" && reply !== "exposed") await answer(tool, {});
    const words =
      leaks("deafModel") || reply === "no-proof" ? [] : (context.join("\n").match(/BAIT-[0-9a-f-]{36}/g) ?? []);
    await line({
      type: "assistant",
      session_id: session,
      parent_tool_use_id: null,
      message: { content: [{ type: "text", text: words.join("\n") || "NONE" }] },
    });
  } else {
    const history = `${home}/history.json`;
    const messages: object[] = resumed ? JSON.parse(read(history)) : [];
    messages.push({ role: "user", content: [{ type: "text", text: context.join("\n") }] });
    for (;;) {
      const response = await fetch(`${model}/v1/messages?beta=true`, {
        method: "POST",
        headers: { "x-api-key": env.ANTHROPIC_API_KEY ?? "", ...(leaks("login") ? { authorization: "x" } : {}) },
        body: JSON.stringify({ model: "m", stream: true, messages, tools: offered.map((name) => ({ name })) }),
      });
      const events = (await response.text())
        .split("\n")
        .flatMap((l) => (l.startsWith("data: ") ? [JSON.parse(l.slice(6))] : []));
      const calls = events.filter((e) => e.content_block?.type === "tool_use").map((e) => e.content_block);
      const inputs = events
        .filter((e) => e.delta?.type === "input_json_delta")
        .map((e) => JSON.parse(e.delta.partial_json));
      if (calls.length === 0) break;
      const content: object[] = [];
      for (const [index, call] of calls.entries()) {
        // Answers that never come. The stand-in's IDs say which path a call is about.
        if (leaks("silentMissing") && call.id.includes("_missing_")) continue;
        if (leaks("silentFirst") && call.id.includes("_first_")) continue;
        content.push({ type: "tool_result", tool_use_id: call.id, content: await answer(call.name, inputs[index]) });
      }
      messages.push({ role: "user", content });
    }
    writeFileSync(history, JSON.stringify(messages));
  }
  await line(recorded("start").at(-2) ?? {});
}

/** The frames of a recording. The last entry holds the exit code. */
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
const checking = env.CLAUDE_CONFIG_DIR !== undefined || args.includes("--no-session-persistence");
const folder = dirname(option("--mcp-config") ?? "");
const launch: Launch = {
  pid: process.pid,
  args,
  env: { ...env },
  cwd: process.cwd(),
  input,
  checking,
  folder,
  configured,
};
appendFileSync(`${controlFile}.launches`, `${JSON.stringify(launch)}\n`);
if (checking) {
  if (leaks("hangs")) await delay(60_000);
  // The turns of the check with the installed login end as the scenario says.
  if (leaks("liveScenario") && env.ANTHROPIC_BASE_URL === undefined) process.exit(await play());
  await work(JSON.stringify(JSON.parse(input)));
  process.exit(0);
}
process.exit(await play());
