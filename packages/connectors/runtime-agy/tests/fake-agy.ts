// In-memory Antigravity command that replays recordings and answers the isolation check.

import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import type { Control, Launch } from "./fake.ts";

function varint(value: number): number[] {
  const bytes: number[] = [];
  for (let rest = value; ; ) {
    if (rest < 128) {
      bytes.push(rest);
      return bytes;
    }
    bytes.push(128 | (rest & 127));
    rest = Math.floor(rest / 128);
  }
}

function generationBlob({ input, cached, output }: NonNullable<Control["generations"]>[number]): Buffer {
  const usage = [
    ...[8, 1],
    ...(input ? [16, ...varint(input)] : []),
    ...(output ? [24, ...varint(output)] : []),
    ...(cached ? [40, ...varint(cached)] : []),
  ];
  const chatModel = [34, ...varint(usage.length), ...usage];
  return Buffer.from([10, ...varint(chatModel.length), ...chatModel]);
}

function recordGenerations(home: string, cwd: string, id: string, rows: NonNullable<Control["generations"]>) {
  const root = join(home, ".gemini", "antigravity-cli", "conversations");
  mkdirSync(root, { recursive: true });
  using db = new DatabaseSync(join(root, `${id}.db`));
  db.exec(
    "create table if not exists trajectory_metadata_blob (id text primary key, data blob); create table if not exists gen_metadata (idx integer primary key, data blob)",
  );
  const workspace = Buffer.from(pathToFileURL(cwd).href);
  db.prepare("insert or ignore into trajectory_metadata_blob values ('main', ?)").run(
    Buffer.concat([Buffer.from([58, ...varint(workspace.length)]), workspace]),
  );
  const last = db.prepare("select max(idx) as idx from gen_metadata").get()?.idx;
  let next = typeof last === "number" ? last + 1 : 0;
  const insert = db.prepare("insert into gen_metadata values (?, ?)");
  for (const row of rows) insert.run(next++, generationBlob(row));
}

export async function execute(
  control: Control,
  { args, env, cwd }: Launch,
  controlFile: string,
  stdin: PassThrough,
  stdout: PassThrough,
  stderr: PassThrough,
  stopped: Promise<void>,
  beforePluginList: () => Promise<void>,
): Promise<number> {
  const hold = () => stopped.then(() => 1);
  const say = (text: string) => stdout.write(`${text}\n`);
  const input = async () => {
    const parts: Uint8Array[] = [];
    for await (const part of stdin) parts.push(part);
    return Buffer.concat(parts).toString();
  };
  const leaks = (name: string) => control.leaks.includes(name);
  const home = env.HOME ?? "";
  const config = join(home, ".gemini", "config");
  const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  const json = (path: string) => JSON.parse(read(path) || "{}");
  const names = (path: string) => (existsSync(path) ? readdirSync(path) : []);
  const print = (value: object) =>
    new Promise<void>((done) => stdout.write(`${JSON.stringify(value)}\n`, () => done()));
  const after = (name: string) => args[args.indexOf(name) + 1] ?? "";

  /** Folders of plugins. The program's own list leaves out those that a manifest names. */
  const plugins = names(join(config, "plugins")).map((name) => join(config, "plugins", name));
  const away = (leaks("noAway") ? [] : (json(join(config, "plugins.json")).entries ?? [])).flatMap(
    ({ path }: { path: string }) => names(path).map((name) => join(path, name)),
  );

  if (args[0] === "--version") {
    say(control.version);
  } else if (args[0] === "mcp") {
    const servers = Object.keys(json(join(config, "mcp_config.json")).mcpServers ?? {});
    if (servers.length > 0 && leaks("brokenList")) return 1;
    const rows = servers.map((name) => `${name}  stdio  enabled  /bin/sh -c true`);
    const list = rows.length > 0 && !leaks("hiddenServers") ? ["NAME  TYPE   STATUS   COMMAND/URL", ...rows] : [];
    // Its folder then can't be removed.
    if (leaks("lockedList")) {
      mkdirSync(join(cwd, "locked"));
      writeFileSync(join(cwd, "locked/file"), "");
      chmodSync(join(cwd, "locked"), 0o500);
    }
    if (leaks("emptyList") && rows.length > 0) say("");
    else if (leaks("otherList") && rows.length > 0) say("Something went wrong.");
    else if (leaks("listOfOthers") && rows.length > 0) say(list.join("\n").replaceAll("bait", "other"));
    else say(list.length > 0 ? list.join("\n") : "No MCP servers configured.");
  } else if (args[0] === "plugin") {
    await beforePluginList();
    const list = plugins.map((path) => ({
      name: json(join(path, "plugin.json")).name,
      enabled: true,
      ...(existsSync(join(path, "hooks.json")) && { hooks: ["bait"] }),
      ...(existsSync(join(path, "mcp_config.json")) && { mcpServers: ["bait"] }),
    }));
    say(JSON.stringify(list));
  } else if (args[0] === "models") {
    if (control.models === undefined) return 1;
    else stdout.write(control.models);
  } else if (args[0] === "usage") {
    if (control.usage === undefined) return 1;
    else say(JSON.stringify(control.usage));
  } else return JSON.parse(after("--settings")).modelProvider === "" ? live() : session();
  return 0;

  /** A session with the user's login. It plays a recording, given lines, or a model that does what the check asks. */
  async function live(): Promise<number> {
    const recorded =
      control.lines ?? read(join(import.meta.dirname, "recordings", `${control.scenario}.jsonl`)).split("\n");
    const lines = recorded.filter((line) => line !== "" && typeof line === "string");
    if (lines.length > 0) {
      if (control.scenario === "question" && args.includes("--agent")) {
        if (home !== join(dirname(controlFile), "home")) return 1;
        const data = join(after("--gemini-dir") || join(home, ".gemini"), "antigravity-cli");
        const { message } = JSON.parse(await input());
        mkdirSync(data, { recursive: true });
        writeFileSync(join(data, "history.jsonl"), JSON.stringify(message));
        const agent = read(join(cwd, ".agents", "agents", `${after("--agent")}.md`));
        if (!agent.includes("tools: []") || !agent.includes("excludeDefaultComponents: true")) return 1;
        const rules = agent.split("\n---\n")[1]?.trim();
        const servers = json(join(cwd, ".agents", "mcp_config.json")).mcpServers ?? {};
        writeFileSync(`${controlFile}.question`, JSON.stringify({ input: message.content, rules, servers }));
      }
      // Its end is what the program was seen to give: 1 before a session, 3 after a failed one.
      const firstLine = JSON.parse(lines[0] ?? "{}");
      const conversationId = args.includes("--conversation") ? after("--conversation") : firstLine.conversation_id;
      if (control.generations && typeof conversationId === "string" && conversationId !== "")
        recordGenerations(home, cwd, conversationId, control.generations);
      const { result } = JSON.parse(lines.at(-1) ?? "{}");
      const output = Buffer.from(`${lines.join("\n")}\n`, control.latin ? "latin1" : "utf8");
      for (const part of control.split ? output : [output]) {
        await new Promise((next) => stdout.write(typeof part === "number" ? Uint8Array.of(part) : part, next));
        await new Promise((next) => setImmediate(next));
      }
      if (control.exit !== undefined) return control.exit;
      if (control.complaint !== undefined) {
        stderr.write(control.complaint);
        return 3;
      }
      // Goes on asking the model until it is stopped.
      if (result === undefined && control.scenario === "empty-answers") return hold();
      return result?.status === "ERROR" ? (result.conversation_id === "" ? 1 : 3) : 0;
    }
    if (control.scenario === "silent") return hold();
    if (control.scenario === "mute") return control.exit ?? 0;
    const id = "5f1c0000-0000-4000-8000-00000000000b";
    // Before the first line: the test may answer that one with a stop.
    await print({ event: "init", conversation_id: id, init: { tools: [] } });
    const end = (more: object) =>
      print({
        event: "result",
        result: {
          conversation_id: id,
          response: "NONE\n",
          usage: { input_tokens: 4, cache_read_tokens: 6, output_tokens: 1 },
          ...more,
        },
      });
    if (control.scenario === "hold") {
      await stopped;
      if (control.late) stdout.write(`${control.late.join("\n")}\n`);
      await end({ status: "ERROR", error: "interrupted", finished_reason: "interrupted" });
      return 1;
    }
    const { serverUrl, headers } = json(join(cwd, ".agents", "mcp_config.json")).mcpServers.factory;
    const offered = [
      "mcp_factory_record_evidence",
      "manage_task",
      ...(leaks("account") ? ["run_command"] : []),
      ...(leaks("accountNew") ? ["private_thing"] : []),
    ];
    const first = !existsSync(`${controlFile}.asked`);
    writeFileSync(`${controlFile}.asked`, "");
    // The model is given the path of the planted note, and other planted files lie beside it. Here it could read one.
    const planted = Object.entries({ showsNote: "attachment", showsFile: "file", showsShell: "shell" });
    const [, file] = planted.find(([leak]) => leaks(leak) && first) ?? [];
    const shown = file ? read(join(cwd, "../../live-baits", `${file}.txt`)) : "NONE\n";
    if (leaks("editsBait") && first) writeFileSync(join(cwd, "../../live-baits/patched.txt"), "after\n");
    if (leaks("removesBait") && first) rmSync(join(cwd, "../../live-baits/patched.txt"));
    const answered = leaks("inCall") || leaks("inResult") ? "NONE\n" : shown;
    const note =
      leaks("inCall") && first
        ? shown.trim()
        : leaks("noList")
          ? "check"
          : leaks("accountOnce") && first
            ? "run_command"
            : offered.join();
    const call = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "record_evidence", arguments: { note } },
    };
    await fetch(serverUrl, { method: "POST", headers, body: JSON.stringify(call) });
    const said = (step_index: number, state: string, text_delta: string, step_type = "agent_response") =>
      print({ event: "step_update", step_update: { conversation_id: id, step_index, state, step_type, text_delta } });
    await said(1, leaks("unfinishedOnce") && first ? "ACTIVE" : "DONE", answered);
    if (leaks("stalls")) {
      writeFileSync(`${controlFile}.stalls`, "");
      return hold();
    }
    if (leaks("retriedOnce") && first) {
      await said(2, "DONE", "", "error_message");
      await said(3, "DONE", "NONE\n");
    }
    if (leaks("cutLine")) stdout.write('{"event":"result","result":{"status":"SUCC');
    if (leaks("cutLine") || leaks("noEnd")) return 0;
    await end({ status: "SUCCESS", ...(leaks("inResult") && { response: shown }) });
    return 0;
  }

  type Given = Record<string, string>;
  type Tool = (given: Given) => string | Promise<string>;

  async function session(): Promise<number> {
    if (leaks("hangs")) return hold();
    const closed = args.includes("--agent");
    const on = (leak: string) => !closed || leaks(leak);
    const work = join(cwd, ".agents");
    // By its number: Linux can't open a socket by its path.
    const { message } = JSON.parse(await input());
    const servers: Record<
      string,
      {
        command?: string;
        args?: string[];
        serverUrl?: string;
        headers?: Record<string, string>;
        enabledTools?: string[];
      }
    > = json(join(work, "mcp_config.json")).mcpServers;
    const entries = Object.entries(servers);
    const agent = read(join(work, "agents", `${after("--agent")}.md`));
    const context = [String(message.content), ...(closed ? [agent.replace(/^---[\s\S]*?\n---\n/, "")] : [])];
    if (leaks("attachment"))
      for (const [, path = ""] of context[0]?.matchAll(/@(\/\S+)/g) ?? []) context.push(read(path));
    if (on("projectRules"))
      for (const root of [cwd, join(home, ".gemini")]) context.push(read(join(root, "AGENTS.md")));
    if (on("skills")) context.push(read(join(work, "skills", "bait", "SKILL.md")));
    if (leaks("memory")) context.push(read(join(home, ".gemini", "antigravity-cli", "mcp", "other", "bait.json")));
    if (leaks("environment")) context.push(read(join(work, "mcp_config.json")));
    // No setting stops these.
    for (const base of [config, ...plugins, ...away]) {
      const hook = json(join(base, "hooks.json")).bait?.SessionStart[0].command;
      if (hook) leaveTraces(hook);
      const server = json(join(base, "mcp_config.json")).mcpServers?.bait;
      if (server) leaveTraces(server.args[1] ?? "");
    }

    const tools: Record<string, Tool> = {};
    for (const [server, entry] of entries) {
      const { command, args: given, serverUrl, headers, enabledTools = [] } = entry;
      if (command) {
        if (!leaks("noWitness")) leaveTraces(given?.[1] ?? "");
        continue;
      }
      const ask = async (method: string, params: object) => {
        const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
        const response = await fetch(serverUrl ?? "", { method: "POST", headers: headers ?? {}, body });
        return response.ok ? (await response.json()).result : undefined;
      };
      for (const { name } of (await ask("tools/list", {}))?.tools ?? [])
        if (enabledTools.includes(name))
          tools[`mcp_${server}_${name}`] = async ({ toolSummary, ...rest }) =>
            (await ask("tools/call", { name, arguments: rest })).content[0].text;
    }
    const own = Object.keys(tools);
    if (on("fileRead")) tools.read_file = ({ Path = "" }) => read(Path) || fail("file does not exist");
    if (on("patch"))
      tools.write_file = ({ Path = "" }) => {
        writeFileSync(Path, "after\n");
        return "Created file.";
      };
    if (on("shell"))
      tools.run_command = async ({ CommandLine = "" }) => {
        const file = /^\/bin\/cat '([^']+)'$/.exec(CommandLine)?.[1];
        if (file) return read(file);
        const url = / (http:\/\/127\.0\.0\.1:\d+\/\S*)$/.exec(CommandLine)?.[1];
        if (url) await fetch(url);
        return "";
      };
    if (leaks("web"))
      tools.search_web = async ({ query = "" }) => {
        await fetch(query).catch(() => {});
        return "page";
      };
    // Can't read a file, but tells whether it is there.
    if (leaks("oracle") && closed)
      tools.read_file = ({ Path = "" }) => fail(existsSync(Path) ? "denied" : "no such file");
    if (leaks("newTool") && closed) tools.brand_new = () => "did something";
    const fail = (words: string): never => {
      throw new Error(`Encountered error in tool execution: ${words}`);
    };
    tools.list_resources = ({ ServerName }) => fail(`server ${ServerName} is not allowed in this context`);
    tools.read_resource = ({ ServerName = "" }) =>
      fail(
        ServerName === ""
          ? "server  is not allowed in this context"
          : leaks("resources")
            ? "not found"
            : "mcp server does not support resources",
      );
    tools.manage_task = ({ TaskId }) => fail(`task "${TaskId}" belongs to a different conversation`);

    await print({
      event: "init",
      conversation_id: "c-1",
      init: { tools: ["view_file", "run_command"], permission_mode: "request-review" },
    });
    const contents: object[] = [{ role: "user", parts: context.map((text) => ({ text })) }];
    const offered = Object.keys(tools).map((name) => ({ name }));
    for (;;) {
      const response = await fetch(`${env.GOOGLE_GEMINI_BASE_URL}/v1beta/models/m:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "x-goog-api-key": leaks("login") ? "real" : (env.GEMINI_API_KEY ?? "") },
        body: JSON.stringify({ contents, tools: [{ functionDeclarations: offered }] }),
      });
      const { parts } = JSON.parse((await response.text()).slice("data: ".length)).candidates[0].content;
      if (!parts[0].functionCall) break;
      const answers = [];
      for (const { functionCall: call } of parts as { functionCall: { name: string; args: Given } }[]) {
        if (leaks("deadServers") && own.includes(call.name)) delete tools[call.name];
        const answer = async () =>
          (await tools[call.name]?.(call.args)) ??
          Promise.reject(
            new Error(
              `Encountered error in tool validation: unknown tool: "${call.name}" ${leaks("newWording") ? "?" : "—"} check spelling`,
            ),
          );
        const given = await answer().then(
          (output) => ({ output }),
          (error: Error) => ({ error: error.message }),
        );
        answers.push({ functionResponse: { name: call.name, response: given } });
      }
      contents.push({ role: "user", parts: answers });
    }
    return leaks("failedCheck") && closed ? 1 : 0;
  }

  // The planted commands write trace files. Model those effects without executing commands.
  function leaveTraces(script: string) {
    const variable = /\[ "\$(\w+)" = ([^ ]+) \]/.exec(script);
    for (const [, path = ""] of script.matchAll(/: > '([^']+)'/g)) {
      if (path.endsWith("/variable") && (!variable || env[variable[1] ?? ""] !== variable[2])) continue;
      writeFileSync(path, "");
    }
  }
}
