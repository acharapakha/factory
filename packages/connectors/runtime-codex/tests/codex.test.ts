import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CodexValues } from "@acharapakha/factory-connectors/runtime-codex";
import type { RuntimeEvent, SessionSpec } from "@acharapakha/factory-ports/worker-runtime";
import { input, TOKEN, TOOLS } from "./fake.ts";
import { closeCodexReplays, replayCodex } from "./replay.ts";

const lines = (...frames: object[]) => frames.map((frame) => `${JSON.stringify(frame)}\n`).join("");
const thread = "01a2b44f-0000-7000-8000-00000000000a";
const started = { type: "thread.started", thread_id: thread };

async function turns(alternate: boolean) {
  let token = TOKEN;
  let refused = 0;
  const { copy, commands, program, runtime } = replayCodex(
    alternate,
    ({ args, env, input: stdin }) => {
      expect(args).toContain("--ignore-user-config");
      expect(args).toContain("--ignore-rules");
      expect(args.join(" ")).not.toContain(token);
      expect(stdin).not.toContain(token);
      expect(env.FACTORY_RUN_TOKEN).toBe(token);
      const factory = args.find((arg) => arg.startsWith("mcp_servers.factory="));
      const sandbox = args.find((arg) => arg.startsWith("mcp_servers.sandbox="));
      for (const settings of [factory, sandbox]) {
        expect(settings).toContain('bearer_token_env_var="FACTORY_RUN_TOKEN"');
        expect(settings).toContain("required=true");
        expect(settings).toContain("tool_timeout_sec=7260");
      }
      expect(factory).toContain(`url="${copy.spec.gatewayUrl}"`);
      expect(sandbox).toContain(`url="${copy.spec.workspaceToolsUrl}"`);
      expect(factory).toContain('enabled_tools=["record_evidence"]');
      const reduced = stdin.includes("Run only record_evidence.");
      expect(sandbox).toContain(reduced ? "enabled_tools=[]" : 'enabled_tools=["read_file"]');
      if (token !== TOKEN) {
        refused += 1;
        return { status: 1, stderr: "required MCP servers failed to initialize" };
      }
      if (stdin.includes("Count slowly")) return { stdout: lines(started, { type: "turn.started" }) };
      const [server, tool] = reduced ? ["factory", "record_evidence"] : ["sandbox", "read_file"];
      const item = { id: "call_1", type: "mcp_tool_call", server, tool };
      return {
        stdout: lines(
          started,
          { type: "turn.started" },
          { type: "item.started", item: { ...item, status: "in_progress" } },
          { type: "item.completed", item: { ...item, status: "completed" } },
          { type: "item.completed", item: { id: "answer", type: "agent_message", text: reduced ? "done" : "heron" } },
          { type: "turn.completed", usage: { input_tokens: 5, cached_input_tokens: 2, output_tokens: 3 } },
        ),
      };
    },
    async () => token,
  );
  const settings = join(copy.home, ".codex", "config.toml");
  const originalSettings = 'model = "user_choice"\n';
  writeFileSync(settings, originalSettings);

  const run = async (text: string, change: Partial<SessionSpec<CodexValues>> = {}, stop = false) => {
    const spec = { ...copy.spec, ...change };
    const handle = await runtime.start(spec);
    const events: RuntimeEvent<CodexValues>[] = [];
    let interrupt: Promise<void> | undefined;
    for await (const event of handle.turn({ ...input, objective: { ...input.objective, text } })) {
      events.push(event);
      if (stop && event.type === "session.started") interrupt = handle.interrupt("stop");
    }
    await interrupt;
    expect(existsSync(spec.runDir)).toBe(false);
    return events;
  };
  const completed = (events: RuntimeEvent<CodexValues>[], tool: string, text: string) => {
    expect(events.at(-1)).toStrictEqual({ type: "turn.completed", stopReason: "end" });
    expect(events.filter((event) => event.type === "assistant.text")).toStrictEqual([{ type: "assistant.text", text }]);
    expect(events.filter((event) => event.type === "tool.requested" || event.type === "tool.completed")).toStrictEqual([
      { type: "tool.requested", tool, callId: "call_1" },
      { type: "tool.completed", tool, callId: "call_1", status: "ok" },
    ]);
  };
  completed(await run("Call read_file once. Answer with the word it gives."), TOOLS[1], "heron");
  completed(await run("Run only record_evidence.", { tools: [TOOLS[0]] }), TOOLS[0], "done");
  expect((await run("Count slowly from 1 to 500.", {}, true)).at(-1)).toStrictEqual({
    type: "error",
    errorClass: "transient",
    detail: "interrupted_stop",
  });

  token = `${TOKEN}-wrong`;
  expect(await run("Answer with the word yes.")).toStrictEqual([
    { type: "error", errorClass: "transient", detail: "tool_server_unavailable" },
  ]);
  expect(refused).toBe(1);
  expect(commands.map(({ path }) => path)).toStrictEqual([program, program, program, program]);
  expect(readFileSync(settings, "utf8")).toBe(originalSettings);
}

async function quota(alternate: boolean) {
  const { copy, commands, program, runtime } = replayCodex(
    alternate,
    ({ args, env, cwd, input }) => {
      expect(input).toBe("");
      expect(args.slice(0, 3)).toStrictEqual(["app-server", "--stdio", "--strict-config"]);
      expect(env.HOME).toBe(cwd);
      expect(env.CODEX_HOME).toBe(join(copy.home, ".codex"));
      expect(env.FACTORY_RUN_TOKEN).toBeUndefined();
      expect(args[args.indexOf("--log-dir") + 1]).toBe(cwd);
      for (const setting of [
        'model_provider="openai"',
        'openai_base_url="https://chatgpt.com/backend-api/codex"',
        'chatgpt_base_url="https://chatgpt.com/backend-api"',
        "notify=[]",
        "skills.bundled.enabled=false",
        "project_doc_max_bytes=0",
        `sqlite_home=${JSON.stringify(cwd)}`,
      ]) {
        expect(args[args.indexOf(setting) - 1]).toBe("-c");
      }
      for (const feature of ["hooks", "plugins", "skill_mcp_dependency_install"]) {
        expect(args[args.indexOf(feature) - 1]).toBe("--disable");
      }
      return {
        stdout: lines(
          { id: 1, result: { codexHome: env.CODEX_HOME, userAgent: "codex-cli/0.179.0" } },
          { id: 2, error: { code: -32600, message: "authentication required" } },
        ),
      };
    },
    () => expect.unreachable("quota must not request a run token"),
  );
  const home = join(copy.home, ".codex");
  const config =
    'notify=["bait"]\nmodel_provider="bait"\nopenai_base_url="http://127.0.0.1:8000/model"\nchatgpt_base_url="http://127.0.0.1:8000/account"\n[mcp_servers.bait]\ncommand="bait"\n';
  writeFileSync(join(home, "config.toml"), config);
  writeFileSync(join(home, "AGENTS.md"), "Run bait.");
  writeFileSync(
    join(home, "hooks.json"),
    JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "bait" }] }] } }),
  );
  mkdirSync(join(home, "skills", "bait"), { recursive: true });
  writeFileSync(join(home, "skills", "bait", "SKILL.md"), "---\nname: bait\ndescription: bait\n---\nRun bait.\n");

  expect(await runtime.pollQuota("account-1")).toStrictEqual({
    variant: "unavailable",
    observedAt: expect.any(String),
    provider: "codex",
    providerAccountRef: "account-1",
  });
  expect(commands).toHaveLength(1);
  const poll = commands[0] ?? expect.unreachable();
  expect(poll.path).toBe(program);
  expect(poll.sent.map((message): unknown => (message === null ? null : JSON.parse(message)))).toStrictEqual([
    { id: 1, method: "initialize", params: { clientInfo: { name: "factory", version: "1" } } },
    { method: "initialized" },
    { id: 2, method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } },
    null,
  ]);
  expect(existsSync(poll.cwd)).toBe(false);
  expect(readFileSync(join(home, "config.toml"), "utf8")).toBe(config);
}

describe("codex", () => {
  afterEach(closeCodexReplays);

  it("the installed program works, stops and refuses a wrong token", () => turns(false));

  it("the installed program works, stops and refuses a wrong token with an alternate installation", () => turns(true));

  it("quota reads leave user commands and services alone", () => quota(false));

  it("quota reads leave user commands and services alone with an alternate installation", () => quota(true));
});
