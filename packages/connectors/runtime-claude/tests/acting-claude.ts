// A stand-in for the Claude program that does a small piece of work through the run's two tool servers, as a model
// would: `node acting-claude.ts <control file> <the program's own arguments>`. The version and the check are played
// by the other stand-in, so a session starts only after the same check as with the real program. What to change is in
// the control file's `work`, and in its `corrected` once the prompt holds what the owner wrote. It repeats safely: what an earlier turn already did is not done again.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as pause } from "node:timers/promises";
import type { Control } from "./fake.ts";

/** The one change this program can make. */
export interface Work {
  readonly path: string;
  readonly old_text: string;
  readonly new_text: string;
  /** The message of the commit, without a quote character. */
  readonly message: string;
}
export interface Helpers {
  readonly folder: string;
  readonly scenario: "replay" | "restart" | "scope" | "timeout" | "cancel" | "limit";
}
type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

const [controlFile = "", ...args] = process.argv.slice(2);
const option = (name: string): string => {
  const at = args.indexOf(name);
  return (at < 0 ? undefined : args[at + 1]) ?? "";
};
if (args[0] === "--version" || args.includes("--no-session-persistence") || process.env.CLAUDE_CONFIG_DIR !== undefined)
  await import("./fake-claude.ts");
else await act();

async function act(): Promise<void> {
  const control: Control & {
    readonly helpers?: Helpers;
    readonly work: Work;
    readonly corrected?: Work & { readonly when: string };
  } = JSON.parse(readFileSync(controlFile, "utf8"));
  const input = await text(process.stdin);
  const prompt = `${readFileSync(option("--append-system-prompt-file"), "utf8")}\n${input}`;
  const { corrected } = control;
  let work = corrected && prompt.includes(corrected.when) ? corrected : control.work;
  const session_id = option("--session-id") || option("--resume");
  const say = (frame: Json) => process.stdout.write(`${JSON.stringify({ ...frame, session_id })}\n`);

  const tools = new Map<string, (input: Json) => Promise<Json>>();
  const configured: { mcpServers: Record<string, { url: string; headers: Record<string, string> }> } = JSON.parse(
    readFileSync(option("--mcp-config"), "utf8"),
  );
  for (const [name, server] of Object.entries(configured.mcpServers)) {
    const ask = await connect(server.url, server.headers);
    const { tools: listed } = await ask("tools/list", {});
    for (const tool of Array.isArray(listed) ? listed : [])
      tools.set(`mcp__${name}__${tool.name}`, (input) => ask("tools/call", { name: tool.name, arguments: input }));
  }
  say({
    type: "system",
    subtype: "init",
    permissionMode: "dontAsk",
    apiKeySource: "none",
    claude_code_version: control.version,
    model: option("--model"),
    tools: [...tools.keys()],
    mcp_servers: Object.keys(configured.mcpServers).map((name) => ({ name, status: "connected" })),
    skills: [],
    slash_commands: [],
  });

  let calls = 0;
  /** One tool call with its two frames. Only the reviewer's write must fail. */
  const use = async (name: string, input: Json, expectRefusal = false): Promise<string> => {
    const id = `call_${++calls}`;
    const frame = (type: string, part: Json) =>
      say({ type, parent_tool_use_id: null, message: { role: type, content: [part] } });
    frame("assistant", { type: "tool_use", id, name, input });
    const call = tools.get(name);
    if (call === undefined) throw new Error(`the run has no tool ${name}`);
    const { content, isError } = await call(input);
    frame("user", { type: "tool_result", tool_use_id: id, content, ...(isError === true && { is_error: true }) });
    const answer = JSON.stringify(content);
    if (expectRefusal && isError !== true) throw new Error("a review could write");
    if (!expectRefusal && isError === true) throw new Error(`${name} failed: ${answer}`);
    return answer;
  };

  const end = (last: string) => {
    say({
      type: "assistant",
      parent_tool_use_id: null,
      message: { role: "assistant", content: [{ type: "text", text: last }] },
    });
    say({
      type: "result",
      subtype: "success",
      is_error: false,
      api_error_status: null,
      stop_reason: "end_turn",
      terminal_reason: "completed",
      num_turns: calls + 1,
      usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 1000, output_tokens: 20 },
      result: last,
    });
  };

  // A run that reviews names the command that shows the change, and the form of the answer.
  const [, show] = /^(git diff [0-9a-f]+ [0-9a-f]+)$/m.exec(prompt) ?? [];
  if (show !== undefined) {
    const { path, new_text } = work;
    if ([...tools.keys()].some((name) => name.startsWith("mcp__factory__"))) throw new Error("a review got a tool");
    await use("mcp__sandbox__run", { command: "touch new-file" }, true);
    const seen = await use("mcp__sandbox__run", { command: show });
    if (!seen.includes(`+${new_text}`)) throw new Error(`not the change: ${seen}`);
    const form: Json = JSON.parse(prompt.split("\n").find((line) => line.startsWith("{")) ?? "");
    const reasons = [{ code: "unsure", text: "Is this the wanted greeting?", paths: [path] }];
    return end(JSON.stringify({ ...form, answer: "ask_owner", summary: "It changes the greeting.", reasons }));
  }

  const [itemId] = /\bitem-[0-9a-f]{64}\b/.exec(prompt) ?? [];
  if (itemId === undefined) throw new Error("neither the prompt nor the turn names the work item");
  await use("mcp__factory__get_work_context", { itemId, depth: "summary" });
  const { helpers } = control;
  if (helpers) {
    const { folder, scenario } = helpers;
    const parallel = scenario === "restart";
    const mark = (what: string) => appendFileSync(join(folder, "agents"), `${what}\n`);
    const frame: { message: { content: { text: string }[] } } = JSON.parse(input);
    const objective = frame.message.content.find(({ text }) => text.startsWith("Objective:"))?.text ?? "";
    const quoted = () => objective.trim().split("\n").at(-1) ?? "";
    const delegate = "mcp__factory__delegate";
    if (objective.includes("All helper parts have ended.")) {
      mark("closing");
      writeFileSync(join(folder, "outcomes"), quoted());
      const head = await use("mcp__sandbox__run", { command: "git rev-parse HEAD" });
      if (!head.includes(JSON.parse(quoted()).headRevision)) throw new Error("closing on a different commit");
      writeFileSync(join(folder, "closing.ready"), "");
      while (existsSync(join(folder, "closing"))) await pause(100);
      return end("Keep the finished change.");
    }
    if (objective.includes("Your delegation request was refused")) {
      mark("alone");
      if (tools.has(delegate)) throw new Error("a refused writer can delegate again");
      writeFileSync(join(folder, "refusal"), quoted());
    } else if (objective.includes("You are a helper working on one part")) {
      if (tools.has(delegate)) throw new Error("a helper got a writer tool");
      const { partIndex } = JSON.parse(quoted());
      mark(`helper ${partIndex + 1}`);
      if (parallel && partIndex < 2) {
        writeFileSync(join(folder, `started-${partIndex}`), "");
        while (!existsSync(join(folder, `started-${1 - partIndex}`))) await pause(100);
      }
      if (partIndex === 2) {
        if (parallel) {
          const greeting = await use("mcp__sandbox__read_file", { path: work.path });
          const farewell = await use("mcp__sandbox__read_file", { path: "farewell.txt" });
          if (!greeting.includes(work.new_text) || !farewell.includes("Goodbye"))
            throw new Error("incomplete combination");
        }
        return end("The wording is clear.");
      }
      if (partIndex === 1) {
        const first = await use("mcp__sandbox__read_file", { path: work.path });
        if (first.includes(work.new_text) === parallel) throw new Error("wrong starting greeting");
        writeFileSync(join(folder, "second.ready"), "");
        while (scenario === "timeout" || scenario === "cancel" || existsSync(join(folder, "second"))) await pause(100);
        work =
          scenario === "scope"
            ? { ...work, old_text: work.new_text, new_text: "Unwanted greeting", message: "Replace the greeting" }
            : { path: "farewell.txt", old_text: "Bye", new_text: "Goodbye", message: "Say goodbye" };
      }
    } else {
      mark("writer");
      const parts = [
        { objective: "Extend the greeting", paths: [work.path] },
        { objective: "Improve the farewell", paths: ["farewell.txt"], dependsOn: parallel ? [] : [0] },
      ];
      if (parallel) parts.push({ objective: "Check both changes", paths: ["notes"], dependsOn: [0, 1] });
      if (scenario === "scope") parts.push({ objective: "Check the wording", paths: ["notes"] });
      if (scenario === "limit")
        for (const path of ["notes", "guide", "examples"]) parts.push({ objective: "Read the text", paths: [path] });
      const answer = await use(delegate, { parts });
      if (!answer.includes("staged")) throw new Error("the plan was not staged");
      return end("Finish after the helpers.");
    }
  }
  const { path, old_text, new_text, message } = work;
  const before = await use("mcp__sandbox__read_file", { path });
  if (!before.includes(JSON.stringify(new_text).slice(1, -1)))
    await use("mcp__sandbox__edit_file", { path, old_text, new_text });
  const command = `git diff --quiet HEAD || git commit --quiet --all --message '${message}'`;
  await use("mcp__sandbox__run", { command });
  await use("mcp__factory__record_evidence", {
    variant: "claim",
    statement: `${path} is changed and committed.`,
    basis: { variant: "unverified", verifyBy: "Read the commit." },
    evidence: [{ variant: "command", command, exitCode: 0, excerpt: "" }],
  });
  end(helpers ? `Changed ${path}.` : "Done.");
}

/** Opens one tool server the way the program does. A reply is one JSON text or a stream of events. */
async function connect(url: string, headers: Record<string, string>) {
  const all: Record<string, string> = {
    ...headers,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  let last = 0;
  const send = async (message: Json): Promise<string> => {
    const reply = await fetch(url, {
      method: "POST",
      headers: all,
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
    });
    const kept = reply.headers.get("mcp-session-id");
    if (kept !== null) all["mcp-session-id"] = kept;
    if (!reply.ok) throw new Error(`${url} answered ${reply.status}`);
    return reply.text();
  };
  const ask = async (method: string, params: Json): Promise<Json> => {
    const id = ++last;
    const body = await send({ id, method, params });
    const messages: unknown[] = body.trimStart().startsWith("{")
      ? [JSON.parse(body)]
      : body.split("\n").flatMap((line) => (line.startsWith("data: {") ? [JSON.parse(line.slice(6))] : []));
    const answer = messages.find((message) => isJson(message) && message.id === id);
    if (!isJson(answer) || !isJson(answer.result)) throw new Error(`${method} failed at ${url}: ${body}`);
    return answer.result;
  };
  const { protocolVersion } = await ask("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "acting-claude", version: "1.0.0" },
  });
  all["mcp-protocol-version"] = String(protocolVersion);
  await send({ method: "notifications/initialized" });
  return ask;
}
