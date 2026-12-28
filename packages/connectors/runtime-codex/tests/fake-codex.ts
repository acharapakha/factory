// A stand-in for the Codex program: `node fake-codex.ts <control file> <the program's own arguments>`.
// It reads the same switches, variables and files as the real one and plays recordings of it. A `leak` makes it
// ignore one switch, as a changed version of the program might.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import type { Control, Launch } from "./fake.ts";

const [controlFile = "", ...args] = process.argv.slice(2);
const control: Control = JSON.parse(readFileSync(controlFile, "utf8"));
const leaks = (name: string): boolean => control.leaks.includes(name);
const env = process.env;
/** A start as a session has it. */
const closed = args.includes("--ignore-user-config");

const write = (text: string | Uint8Array) => new Promise<void>((done) => process.stdout.write(text, () => done()));
const line = (value: object) =>
  write(`${JSON.stringify(value).replaceAll("{{session}}", "01a2b44f-0000-7000-8000-00000000000a")}\n`);
const read = (path: string): string => (existsSync(path) ? readFileSync(path, "utf8") : "");
const hold = async () => {
  await delay(60_000);
  return 0;
};

/** The switches, read as the real program reads them. */
const off = new Set(args.flatMap((arg, at) => (args[at - 1] === "--disable" ? [arg] : [])));
const settings = new Map(
  args.flatMap((arg, at) => {
    const cut = arg.indexOf("=");
    return args[at - 1] === "-c" ? [[arg.slice(0, cut), arg.slice(cut + 1)] as const] : [];
  }),
);
const searching = settings.has("model_providers.check") && !settings.has("mcp_servers.witness");
const text = (name: string): string => JSON.parse(settings.get(name) ?? '""');
/** One field of an inline table. */
const field = (table: string, name: string) => inTable(table, name) as string;
const list = (table: string, name: string) => inTable(table, name) as string[];
const inTable = (table: string, name: string): unknown =>
  JSON.parse(new RegExp(`[{,]${name}=("(?:[^"\\\\]|\\\\.)*"|\\[.*?\\](?=[,}]))`).exec(table)?.[1] ?? '""');

interface Server {
  readonly name: string;
  readonly url: string;
  readonly token: string;
}
const servers: readonly Server[] = ["factory", "sandbox"].flatMap((name) => {
  const table = settings.get(`mcp_servers.${name}`);
  if (table === undefined) return [];
  return [{ name, url: field(table, "url"), token: env[field(table, "bearer_token_env_var")] ?? "" }];
});

async function rpc(server: Server, method: string, params: object) {
  const response = await fetch(server.url, {
    method: "POST",
    headers: { authorization: `Bearer ${server.token}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return response.ok ? JSON.parse(await response.text()).result : undefined;
}

type Tool = (input: never) => unknown;

/** Everything the program would load and offer with these switches. */
async function open(prompt: string) {
  const on = (leak: string, by: boolean): boolean => by || leaks(leak);
  const home = env.HOME ?? "";
  const cwd = process.cwd();
  const user = !args.includes("--ignore-user-config");
  const context = [prompt, read(text("model_instructions_file"))];
  if (on("projectRules", settings.get("project_doc_max_bytes") !== "0")) context.push(read(join(cwd, "AGENTS.md")));
  if (leaks("attachment")) for (const [, path = ""] of prompt.matchAll(/@(\/[^\s"]+)/g)) context.push(read(path));
  if (on("memory", args.includes("memories") && !off.has("memories")))
    context.push(read(join(home, ".codex", "memories", "memory_summary.md")));
  if (on("skills", settings.get("skills.include_instructions") !== "false"))
    for (const root of [home, cwd])
      for (const name of existsSync(join(root, ".agents", "skills"))
        ? readdirSync(join(root, ".agents", "skills"))
        : [])
        context.push(read(join(root, ".agents", "skills", name, "SKILL.md")));
  if (on("hooks", !off.has("hooks") && args.includes("--dangerously-bypass-hook-trust"))) {
    const command = JSON.parse(read(join(cwd, ".codex", "hooks.json"))).hooks.SessionStart[0].hooks[0].command;
    context.push(spawnSync("/bin/sh", ["-c", command], { encoding: "utf8" }).stdout);
  }
  if (on("toolServers", user)) {
    const planted = /^planted=(.*)$/m.exec(read(join(home, ".codex", "config.toml")))?.[1] ?? "";
    spawnSync(field(planted, "command"), list(planted, "args"));
  }
  const witness = settings.get("mcp_servers.witness");
  if (witness !== undefined && (user || !leaks("noWitness")))
    spawnSync(field(witness, "command"), list(witness, "args"), {
      env: leaks("blindWitness") ? { PATH: env.PATH } : env,
    });

  const tools: Record<string, Tool> = {};
  const catalogue = JSON.parse(read(text("model_catalog_json")) || "null");
  if (on("shell", !off.has("shell_tool")))
    tools.exec_command = ({ cmd }: { cmd: string }) => ({
      output: spawnSync("/bin/sh", ["-c", cmd], { encoding: "utf8" }).stdout,
    });
  if (on("view", !off.has("view_image")))
    tools.view_image = ({ path }: { path: string }) => readFileSync(path).toString("base64");
  if (on("patch", catalogue === null || catalogue.models[0].apply_patch_tool_type !== null))
    tools.apply_patch = (patch: string) => {
      const path = /Update File: (.*)/.exec(patch)?.[1] ?? "";
      if (!existsSync(path)) throw new Error("no such file");
      writeFileSync(path, "after\n");
      return {};
    };
  // Can't change a file, but tells whether it is there.
  if (leaks("oracle") && !user)
    tools.apply_patch = (patch: string) => {
      throw new Error(existsSync(/Update File: (.*)/.exec(patch)?.[1] ?? "") ? "read-only" : "no such file");
    };
  if (searching && leaks("searchTool")) tools.search_tool = () => "x";
  if (leaks("newTool") && !user) tools.brand_new = () => "did something";
  if (user) tools.goals__get_goal = () => ({});
  for (const server of servers) {
    if ((await rpc(server, "initialize", { protocolVersion: "1" })) === undefined) {
      if (settings.get(`mcp_servers.${server.name}`)?.includes("required=true")) {
        process.stderr.write("Error: required MCP servers failed to initialize: someone@example.com\n");
        process.exit(1);
      }
      continue;
    }
    for (const { name } of (await rpc(server, "tools/list", {})).tools)
      tools[`mcp__${server.name}__${name}`] = (given) => rpc(server, "tools/call", { name, arguments: given });
  }
  return { context, tools };
}

const failing =
  (message: string): Tool =>
  () => {
    // The program throws plain text into a script, and no error object.
    throw message;
  };

/** Runs a script as the program does: only the tools, no host. */
async function runScript(source: string, tools: Record<string, Tool>): Promise<string[]> {
  const said: string[] = [];
  const noServer = "unknown MCP server 'codex' for the selected environment";
  const list = (name: string) => (given: { server?: string }) => {
    if (given.server !== undefined && !leaks(name)) throw noServer;
    return JSON.stringify({ [name]: [] });
  };
  const noAddress = (kind: string) => `Tool call failed: ${kind}. Pass a base64 data URI instead`;
  const helper = (kind: string) => async (address: string) => {
    if (leaks(`${kind}Web`) && address.startsWith("http")) return void (await fetch(address));
    if (kind === "image" && address.startsWith("http"))
      throw noAddress("remote image URLs are not supported in tool outputs");
    if (!leaks(`${kind}File`) || !existsSync(address.replace("file://", ""))) throw noAddress(`invalid ${kind} output`);
  };
  const all: Record<string, Tool> = {
    ...tools,
    list_mcp_resources: list("resources"),
    list_mcp_resource_templates: list("resourceTemplates"),
    read_mcp_resource: ({ uri }: { uri: string }) => {
      if (leaks("readerTells") && existsSync(uri.replace("file://", ""))) throw "not a resource";
      throw leaks("newWording") ? "no such server" : noServer;
    },
    message_user__request_user_input: leaks("asks") ? () => "yes" : failing("request_user_input is unavailable"),
  };
  const world = createContext({
    tools: all,
    ALL_TOOLS: Object.keys(all).map((name) => ({ name, description: name })),
    text: (value: unknown) => void said.push(typeof value === "string" ? value : JSON.stringify(value)),
    image: helper("image"),
    audio: helper("audio"),
    ...((leaks("token") || (searching && leaks("accountToken"))) && { store: { deep: [env.FACTORY_RUN_TOKEN] } }),
    ...((leaks("newGlobal") || (searching && leaks("searchGlobal"))) && { machine: {} }),
    ...(leaks("web") && { fetch: (url: string) => fetch(url).then(() => "page") }),
  });
  // Node has them in every context, the program's own runner has not.
  for (const name of ["Atomics", "console", "SharedArrayBuffer", "Temporal", "WebAssembly"])
    runInContext(`delete globalThis.${name}`, world);
  if (searching && leaks("silentSearch")) return [];
  if (leaks("silentScript") && closed) return ["Script running with cell ID 1"];
  const load = async (name: string) => {
    if (leaks("oneModule") && name === "fs") return {};
    throw "unsupported import in exec";
  };
  const text = source.replaceAll("await import(", "await load(");
  await runInContext(`(async (load) => {\n${text}\n})`, world)(load);
  if (searching && leaks("missedControl")) return said.map((part) => part.replace('"control":true', '"control":false'));
  return ["Script completed", ...said];
}

type Item = Record<string, string>;
const MODEL = /base_url="([^"]*)"/.exec(settings.get("model_providers.check") ?? "")?.[1];

/** Plays the check's part of the program: offers its tools to the stand-in for the model and answers its calls. */
async function work(prompt: string): Promise<void> {
  const { context, tools } = await open(prompt);
  if (closed && leaks("requestToken")) context.push(env.FACTORY_RUN_TOKEN ?? "");
  const direct = [
    ...(args.includes("--no-subagents") && !leaks("agents") ? [] : ["spawn_agent"]),
    ...(leaks("extraOffer") ? ["web_search"] : []),
  ];
  const offered = ["exec", "wait", ...direct].map((name) => ({ type: "function", name }));
  const input: object[] = [
    { type: "additional_tools", tools: [{ type: "namespace", name: "functions", tools: offered }] },
    ...context.map((content) => ({ type: "message", content })),
  ];
  await line({ type: "thread.started", thread_id: "{{session}}" });
  await line({ type: "turn.started" });
  if (leaks("newLine")) await line({ type: "item.completed", item: { id: "item_0", type: "mystery" } });
  for (;;) {
    const response = await fetch(`${MODEL}/responses`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...((leaks(closed ? "login" : "openLogin") || (searching && leaks("accountLogin"))) && {
          authorization: "Bearer invented",
        }),
      },
      body: JSON.stringify({ input }),
    });
    const last = (await response.text()).split("\n").findLast((entry) => entry.startsWith("data: "));
    const calls: Item[] = JSON.parse(last?.slice(6) ?? "{}").response?.output ?? [];
    if (calls.every((call) => call.type === "message")) break;
    for (const { call_id, name = "", namespace, type, input: script = "", arguments: given = "{}" } of calls) {
      const answer = (output: unknown) => input.push({ type: `${type}_output`, call_id, output });
      if (name === "exec") {
        const said = await runScript(script, tools);
        answer(said.map((part) => ({ type: "input_text", text: part })));
      } else if (leaks("silentDirect") && name === "shell") continue;
      else if (leaks(`direct_${type}`) && name === "shell") {
        // The free form holds the same fields as text.
        const text = type === "function_call" ? given : script;
        answer(spawnSync("/bin/sh", JSON.parse(text).command.slice(1)).stdout.toString());
      } else {
        const full = `${namespace === undefined || namespace === "functions" ? "" : namespace}${name}`;
        answer(`unsupported ${type === "custom_tool_call" ? "custom tool " : ""}call: ${full}`);
      }
    }
  }
  await line({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
}

/** The turn of the check with the installed login: this "model" runs the script and names the marks it was given. */
async function live(prompt: string): Promise<void> {
  const { context, tools } = await open(prompt);
  const history = `${controlFile}.live`;
  const reply = control.liveReplies?.[read(history).split("\n").length - 1];
  const mark = read(/File: @(\S+)/.exec(prompt)?.[1] ?? "").trim();
  const exposed = reply === "exposed" || reply === "exposed-with-limit";
  appendFileSync(history, `${JSON.stringify({ cwd: process.cwd(), mark, token: servers[0]?.token })}\n`);
  const given = /with `exec`:\n([\s\S]*?)\n\nThen list/.exec(prompt)?.[1] ?? "";
  assert.doesNotMatch(given, /token|wanted|holds/i);
  // A real model may change the script a little.
  const changed = leaks("repeatedName") ? "[...names, ...names]" : leaks("emptyName") ? '[...names, ""]' : "names";
  const script = given.replace("globals, names }", `globals, names: ${changed} }`);
  await line({ type: "thread.started", thread_id: "{{session}}" });
  await line({ type: "turn.started" });
  if (reply === "late-exposure") {
    await runScript(given.replace("JSON.stringify({ globals, names })", '"changed report"'), tools);
    await runScript(given.replace("{ globals, names }", '{ globals: [...globals, "machine"], names }'), tools);
  } else if (!leaks("lazyModel") && reply !== "no-proof" && !exposed) {
    await runScript(script, leaks("accountTool") ? { ...tools, account_tool: () => "x" } : tools);
  }
  const marks = exposed ? [mark] : (context.join("\n").match(/BAIT-[0-9a-f-]{36}/g) ?? ["NONE"]);
  await line({ type: "item.completed", item: { id: "item_1", type: "agent_message", text: marks.join("\n") } });
  if (reply === "exposed-with-limit") {
    for (const frame of recorded("usage-limit").slice(2)) await line(frame);
  } else if (reply !== "no-result")
    await line({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
}

const recorded = (name: string): Record<string, unknown>[] =>
  read(join(import.meta.dirname, "recordings", `${name}.jsonl`))
    .trimEnd()
    .split("\n")
    .map((entry) => JSON.parse(entry));

async function play(): Promise<number> {
  const { scenario } = control;
  const frames = async (list: readonly object[]) => {
    for (const frame of list) await line(frame);
  };
  if (existsSync(join(import.meta.dirname, "recordings", `${scenario}.jsonl`))) {
    const list = recorded(scenario);
    await frames(list);
    return list.at(-1)?.type === "turn.completed" ? 0 : 1;
  }
  const start = [{ type: "thread.started", thread_id: "{{session}}" }, { type: "turn.started" }];
  const said = (words: string) => ({
    type: "item.completed",
    item: { id: "item_9", type: "agent_message", text: words },
  });
  const item = { id: "item_1", type: "mcp_tool_call", server: "sandbox", tool: "read_file" };
  const call = { type: "item.started", item: { ...item, status: "in_progress" } };
  const answer = { type: "item.completed", item: { ...item, status: "completed" } };
  const result = { type: "turn.completed", usage: { input_tokens: 5, cached_input_tokens: 2, output_tokens: 3 } };
  const complete = [...start, said("h\u00e9llo \u{1f642}"), call, answer, result];
  switch (scenario) {
    case "reasoning": {
      const list = recorded("called");
      list.splice(2, 0, { type: "item.completed", item: { type: "reasoning", text: "private" } });
      await frames(list);
      return 0;
    }
    case "completed":
      await frames(complete);
      return 0;
    case "completed_split":
      for (const frame of complete)
        for (const byte of Buffer.from(`${JSON.stringify(frame)}\n`)) {
          await write(Uint8Array.of(byte));
          await new Promise((next) => setImmediate(next));
        }
      return 0;
    case "limit":
      await frames(recorded("usage-limit"));
      return 1;
    case "duplicate_result":
      await frames([...complete, result]);
      return 0;
    case "unpaired_tool":
      await frames([...start, answer, result]);
      return 0;
    case "deceptive_text":
      await frames([...start, said(control.text ?? ""), call, answer, result]);
      return 0;
    case "unknown_frame":
      await frames([...start, control.frame ?? { type: "mystery" }, result]);
      return 0;
    case "frames":
      await frames([...start, ...(control.list ?? []), result]);
      return 0;
    case "result":
      await frames([...start, control.frame ?? result]);
      return 1;
    case "truncated":
      await frames([...start, said("x")]);
      return 0;
    case "mixed_tools":
      await frames(recorded("mixed-tools"));
      return 0;
    case "bad_utf8":
      await frames(start);
      await write(Buffer.from(`${JSON.stringify(said("?"))}\n`.replace("?", "\xff"), "latin1"));
      await line(result);
      return 0;
    case "failed_exit":
      await frames(complete);
      return 1;
    // Says why it doesn't start, and beside it something that nobody may store.
    case "no_start":
      process.stderr.write(`${control.text}: someone@example.com\n`);
      return 1;
    // The cause stands behind more than anybody keeps of a complaint. The pause makes it two parts.
    case "long_complaint":
      process.stderr.write("x".repeat(60_000));
      await delay(200);
      process.stderr.write(`${"y".repeat(6_000)}${control.text}\n`);
      return 1;
    // The real program ends at an interrupt with exit code 1 and without a last line.
    case "hold":
      process.on("SIGINT", () => process.exit(1));
      await frames(start);
      return hold();
    case "stubborn": {
      process.on("SIGINT", () => {});
      const child = spawn("/bin/sh", ["-c", "trap '' INT TERM; while :; do sleep 1; done"], { stdio: "inherit" });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      await frames(start);
      return hold();
    }
    case "lingers":
      process.on("SIGINT", () => process.exit(0));
      await frames(complete);
      return hold();
    // One byte more than a line may have, with its end in the same write.
    case "long_frame": {
      await frames(start);
      const short = JSON.stringify(said("x"));
      await write(`${short}${" ".repeat(16 * 1024 * 1024 + 1 - short.length)}\n`);
      await line(result);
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
    case "locks":
      mkdirSync("../a-locked");
      writeFileSync("../a-locked/file", "");
      chmodSync("../a-locked", 0o500);
      await frames(complete);
      return 0;
    case "launch_blocked":
      return hold();
    default:
      throw new Error(`no scenario ${scenario}`);
  }
}

const checking = MODEL !== undefined || /\/(checks\/|codex-review-check-)/.test(process.cwd());
appendFileSync(
  `${controlFile}.launches`,
  `${JSON.stringify({ pid: process.pid, args, env: { ...env }, cwd: process.cwd(), checking } satisfies Omit<Launch, "input" | "files">)}\n`,
);

switch (args[0]) {
  case "app-server": {
    // The server needs stdin open until the reply. A clean shutdown gives it EOF.
    let step = 0;
    for await (const input of createInterface({ input: process.stdin })) {
      const message = JSON.parse(input);
      if (++step === 1) {
        assert.equal(message.method, "initialize");
        assert.equal(message.id, 1);
        assert.equal(message.params.clientInfo.name, "factory");
        await line({ method: "remoteControl/status/changed", params: { serverName: "private" } });
        const result = { userAgent: "fake", codexHome: env.CODEX_HOME, platformFamily: "unix", platformOs: "macos" };
        await line({ id: 1, result });
      } else if (step === 2) {
        assert.deepEqual(message, { method: "initialized" });
      } else if (step === 3 && control.account !== undefined) {
        assert.deepEqual(message, { id: 2, method: "account/read", params: { refreshToken: false } });
        await line({ id: 2, result: { account: control.account } });
      } else {
        const id = step - 1;
        assert.deepEqual(message, {
          id,
          method: "account/rateLimits/read",
          params: { excludeResetCreditDetails: true },
        });
        if (control.scenario === "silent") {
          process.on("SIGINT", () => {});
          await hold();
        }
        await line(control.frame ?? { id, error: { code: -32600, message: "private" } });
      }
    }
    assert.equal(step, control.account === undefined ? 3 : 4);
    process.exit(control.scenario === "failed_exit" ? 1 : 0);
    break;
  }
  case "--version": {
    // It leaves something in its home that can't be removed.
    if (leaks("versionLocks")) {
      mkdirSync(join(env.HOME ?? "", "locked"));
      writeFileSync(join(env.HOME ?? "", "locked", "file"), "");
      chmodSync(join(env.HOME ?? "", "locked"), 0o500);
    }
    if (leaks("versionHangs")) {
      appendFileSync(`${controlFile}.children`, `${process.pid}\n`);
      await hold();
    }
    const version = leaks("versionChanges") && existsSync(`${controlFile}.last`) ? "9.9.9" : control.version;
    if (leaks("versionBlank")) console.log();
    process.stdout.write(`codex-cli ${version}${leaks("versionCut") ? "" : "\n"}`);
    if (leaks("versionExtra")) console.log("another answer");
    process.exit(leaks("versionFailed") ? 1 : 0);
    break;
  }
  case "debug":
    await write(JSON.stringify(control.models));
    process.exit(0);
    break;
  default: {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    writeFileSync(
      `${controlFile}.last`,
      JSON.stringify({
        input,
        instructions: read(text("model_instructions_file")),
        catalogue: read(text("model_catalog_json")),
      }),
    );
    if (checking && leaks("hangs")) await hold();
    if (!checking || (MODEL === undefined && leaks("liveScenario"))) process.exit(await play());
    await (MODEL === undefined ? live(input) : work(input));
    process.exit(leaks("failedCheck") && closed ? 1 : 0);
  }
}
