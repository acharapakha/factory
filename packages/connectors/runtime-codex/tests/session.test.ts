// Sessions through the port, on a stand-in for the program that plays cleaned recordings of the real one.

import "@acharapakha/factory-testkit-processes";
import { afterAll, afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import timers from "node:timers/promises";
import type { CodexValues } from "@acharapakha/factory-connectors/runtime-codex";
import type { AssignmentId } from "@acharapakha/factory-contracts";
import {
  type RuntimeEvent,
  RuntimeFault,
  type SessionHandle,
  type SessionSpec,
  type TurnInput,
} from "@acharapakha/factory-ports/worker-runtime";
import { DECEPTIVE_TEXT, workerRuntimeConformance } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { alive, type Control, type Installed, input, install, MODEL, PROFILE, TOKEN, TOOLS, until } from "./fake.ts";

type Events = RuntimeEvent<CodexValues>[];
const refusal = (reason: string) => (error: unknown) => error instanceof RuntimeFault && error.reason === reason;

let fake: Installed;
let shared: Installed | undefined;

async function read(handle: SessionHandle<CodexValues>, given: TurnInput<CodexValues> = input): Promise<Events> {
  const events: Events = [];
  for await (const event of handle.turn(given)) events.push(event);
  return events;
}

/** Runs a first turn and gives the reference to its conversation. */
async function startedRef({ runtime, spec }: Installed) {
  const [first] = await read(await runtime.start(spec));
  if (!(first?.type === "session.started")) expect.unreachable();
  return runtime.sessionRef(first.nativeSessionId);
}

async function play(control: Partial<Control>, spec: SessionSpec<CodexValues> = fake.spec): Promise<Events> {
  fake.set(control);
  return read(await fake.runtime.start(spec));
}

const lastLaunch = () => fake.launches().at(-1) ?? expect.unreachable("nothing was launched");

describe("session", () => {
  beforeAll(async () => {
    shared = install();
    fake = install();
  });

  afterAll(() => {
    // The last one gives the home back that was there before.
    fake?.dispose();
    shared?.dispose();
  });

  // Why: the port's own rules for every connector, over in-memory processes and pipes.
  // Why: the program shows nothing while its model thinks. Without its own limit the host would stop good work.
  it("the runtime allows 30 minutes, far more than the 544 seconds of the longest real stretch", () => {
    expect(fake.runtime.quietMs).toBe(30 * 60_000);
  });

  workerRuntimeConformance("codex", async () => {
    const installed = shared ?? expect.unreachable("no installation");
    installed.set({ scenario: "completed", text: DECEPTIVE_TEXT });
    const ref = await startedRef(installed);
    const count = () => installed.launches().length;
    const opened = count();
    let armed = opened;
    return {
      runtime: installed.runtime,
      spec: installed.spec,
      ref,
      input,
      play: (scenario) => {
        armed = count();
        installed.set({ scenario });
      },
      launches: () => count() - opened,
      running: () => installed.launches().filter((launch) => alive(launch.pid)).length,
      launchEntered: () => until(() => count() > armed, "the launch"),
      dispose: async () => {},
    };
  });

  afterEach(() => {
    // Why: nothing of a run may stay behind, however it ended.
    expect(existsSync(fake.spec.runDir), "the run folder is still there").toBe(false);
    expect(fake.launches().filter((launch) => alive(launch.pid))).toStrictEqual([]);
    expect(fake.children().filter(alive)).toStrictEqual([]);
  });

  describe("recordings of the real program", () => {
    it("a turn calls a tool through its script and completes", async () => {
      // The recording has no reasoning item. Insert one before the script begins.
      const events = await play({ scenario: "reasoning" });
      expect(events.slice(0, 1)).toStrictEqual([
        { type: "session.started", nativeSessionId: "01a2b44f-0000-7000-8000-00000000000a", cliVersion: "0.179.0" },
      ]);
      // The script itself is no tool call: only what it calls counts. Cached input is part of the input.
      expect(events.slice(1)).toStrictEqual([
        { type: "working" },
        { type: "tool.requested", tool: "mcp__factory__record_evidence", callId: "item_1" },
        { type: "tool.completed", tool: "mcp__factory__record_evidence", callId: "item_1", status: "ok" },
        { type: "assistant.text", text: "heron" },
        {
          type: "usage",
          inputTokens: 4899,
          outputTokens: 74,
          cachedTokens: 2392,
          cacheWriteTokens: 0,
          quality: "exact",
        },
        { type: "turn.completed", stopReason: "end" },
      ]);
    });

    // Why: a draft that the model writes during its work must not count as its final answer.
    it("marks what the program calls commentary, and nothing else", async () => {
      const said = (id: string, text: string, phase?: string) => ({
        type: "item.completed",
        item: { id, type: "agent_message", text, ...(phase && { phase }) },
      });
      const list = [
        said("a", "Draft.", "commentary"),
        said("b", "Done.", "final_answer"),
        said("c", "Old."),
        said("d", ""),
        // The host must see a blank last message, or it would take the one before it for the answer.
        said("e", " "),
      ];
      const events = await play({ scenario: "frames", list });
      expect(events.filter((event) => event.type === "assistant.text")).toStrictEqual([
        { type: "assistant.text", text: "Draft.", commentary: true },
        { type: "assistant.text", text: "Done." },
        { type: "assistant.text", text: "Old." },
        { type: "assistant.text", text: "" },
        { type: "assistant.text", text: " " },
      ]);
    });

    // Why: the host waits, asks for a login or starts again by these. One taken for another wastes a run or a day.
    for (const [scenario, end] of [
      ["usage-limit", { type: "turn.limit", kind: "quota", resetsAt: null, detail: "provider_limit" }],
      ["rate-limit", { type: "turn.limit", kind: "rate", resetsAt: null, detail: "provider_limit" }],
      ["login-refused", { type: "error", errorClass: "auth", detail: "login_refused" }],
      ["high-demand", { type: "error", errorClass: "transient", detail: "provider_unavailable" }],
      ["unavailable", { type: "error", errorClass: "transient", detail: "provider_unavailable" }],
      ["conversation-full", { type: "error", errorClass: "transient", detail: "conversation_too_long" }],
      // The turn "completed" while the script still waited for a tool.
      ["call-left-open", { type: "error", errorClass: "transient", detail: "call_left_open" }],
      ["interrupted", { type: "error", errorClass: "transient", detail: "output_ended_early" }],
    ] as const)
      it(`${scenario} ends with its own cause`, async () => {
        expect((await play({ scenario })).at(-1)).toStrictEqual(end);
      });
  });

  // Why: a limit can follow paid input. Only the counts the program supplies belong in the report.
  it("a failed turn reports measured input before the limit, including cache writes when known", async () => {
    const failed = { type: "turn.failed", error: { message: "Quota exceeded." } };
    const limit = { type: "turn.limit", kind: "quota", resetsAt: null, detail: "provider_limit" };
    const counts = { input_tokens: 9, cached_input_tokens: 3, output_tokens: 0 };
    for (const written of [2, undefined]) {
      const usage = { ...counts, cache_write_input_tokens: written };
      const events = await play({ scenario: "result", frame: { ...failed, usage } });
      expect<unknown>(events.slice(1)).toStrictEqual([
        {
          type: "usage",
          inputTokens: 9,
          cachedTokens: 3,
          outputTokens: 0,
          ...(written === undefined ? {} : { cacheWriteTokens: written }),
          quality: "exact",
        },
        limit,
      ]);
    }
    const usage = { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0 };
    expect<unknown>((await play({ scenario: "result", frame: { ...failed, usage } })).slice(1)).toStrictEqual([limit]);
  });

  describe("the program did something it must not", () => {
    const stray = (tool: string) => ({ type: "item.completed", item: { id: "item_3", type: "tool_call", tool } });
    const own = { id: "item_3", type: "mcp_tool_call", tool: "x", status: "in_progress" };
    for (const [name, control] of [
      [
        "a reader's name on a server of ours",
        {
          scenario: "unknown_frame",
          frame: { type: "item.started", item: { ...own, server: "factory", tool: "read_mcp_resource" } },
        },
      ],
      [
        "a longer name than a reader's",
        {
          scenario: "unknown_frame",
          frame: { type: "item.started", item: { ...own, server: "sandbox", tool: "read_mcp_resource__x" } },
        },
      ],
      ["it ran a command", { scenario: "host-tool" }],
      ["a shell call", { scenario: "stray-tools" }],
      ["an unknown tool", { scenario: "unknown_frame", frame: stray("brand_new") }],
      [
        "a third tool server",
        { scenario: "unknown_frame", frame: { type: "item.started", item: { ...own, server: "x" } } },
      ],
      [
        "another tool of ours",
        { scenario: "unknown_frame", frame: { type: "item.started", item: { ...own, server: "factory" } } },
      ],
    ] satisfies readonly (readonly [string, Partial<Control>])[])
      it(`${name}: the turn fails`, async () => {
        const last = (await play(control)).at(-1);
        expect(last).toStrictEqual({ type: "error", errorClass: "adapter_incompatible", detail: "host_tool_answered" });
      });

    // Why: Codex really makes this call. It reads only what the two servers offer.
    it("a list of what the servers offer doesn't end the turn", async () => {
      const item = { ...own, server: "codex", tool: "list_mcp_resources" };
      const events = await play({ scenario: "unknown_frame", frame: { type: "item.started", item } });
      if (!events.some((e) => e.type === "tool.requested" && e.tool === "mcp__codex__list_mcp_resources"))
        expect.unreachable();
      if (events.some((e) => e.type === "error" && e.detail === "host_tool_answered")) expect.unreachable();
    });

    // Why: the name shows which line ended the ticket. It is stored, so nothing else of the line may be in it.
    for (const [frame, detail] of [
      [{ type: "item.completed", item: { type: "new_thing", text: "secret" } }, "unknown_frame_item_completed"],
      [{ type: "a secret/../path" }, "unknown_frame"],
      [{ type: "someone_private" }, "unknown_frame"],
      [{ type: "item.completed", item: { type: "hook_prompt" } }, "hook_ran"],
    ] as const)
      it(`an unknown line ends the turn: ${detail}`, async () => {
        fake.set({ scenario: "unknown_frame", frame });
        const handle = await fake.runtime.start(fake.spec);
        const last = (await read(handle)).at(-1);
        expect(last).toStrictEqual({ type: "error", errorClass: "adapter_incompatible", detail });
        // Else the host would give the files to another agent.
        expect(handle.unread?.()).toBe(true);
      });
  });

  // Why: without a line of output only its complaint tells the host whether to try again. That text names accounts and
  // addresses, so it must never be passed on.
  describe("a program that doesn't start names the cause and nothing else", () => {
    for (const [text, errorClass, detail] of [
      ["Error: required MCP servers failed to initialize", "transient", "tool_server_unavailable"],
      ["Unknown feature flag: x", "adapter_incompatible", "start_settings_refused"],
      ["Something else", "transient", "output_ended_early"],
    ] as const)
      it(detail, async () => {
        expect(await play({ scenario: "no_start", text })).toStrictEqual([{ type: "error", errorClass, detail }]);
      });
  });

  // Why: a program that complains without end must not fill the host's memory. What is cut off is not looked at.
  it("only the beginning of a complaint is read", async () => {
    const text = "Error: required MCP servers failed to initialize";
    expect(await play({ scenario: "long_complaint", text })).toStrictEqual([
      { type: "error", errorClass: "transient", detail: "output_ended_early" },
    ]);
  });

  it("drains the interrupted invocation and resumes its thread for a remark", async () => {
    fake.set({ scenario: "hold" });
    const handle = await fake.runtime.start(fake.spec);
    let native: string | undefined;
    for await (const event of handle.turn(input)) {
      if (event.type === "session.started") {
        native = event.nativeSessionId;
        expect(handle.pauseForRemark?.()).toBe(true);
      } else {
        expect(event).toEqual({ type: "error", errorClass: "transient", detail: "paused_for_remark" });
      }
    }
    expect(handle.unread?.()).toBe(false);
    if (!native) expect.unreachable();
    const ref = fake.runtime.sessionRef(native);
    fake.set({ scenario: "completed" });
    const events = await read(await fake.runtime.resume(ref, fake.spec), {
      ...input,
      objective: { ...input.objective, text: "Follow the owner's new remark." },
    });
    expect(events[0]).toMatchObject({ type: "session.started", nativeSessionId: native });
    expect(events.at(-1)).toEqual({ type: "turn.completed", stopReason: "end" });
  });

  describe("the start", () => {
    // Why: this is the whole list. An argument or a variable more could open a route to the host.
    it("has exactly the closed arguments and the allowed variables, and the token in one variable", async () => {
      process.env.FACTORY_TEST_PARENT = "secret";
      fake.set({ scenario: "hold" });
      const root = fake.spec.runDir;
      const handle = await fake.runtime.start(fake.spec);
      try {
        for await (const _event of handle.turn(input)) {
          if ((statSync(root).mode & 0o777) !== 0o700) expect.unreachable();
          expect(readdirSync(join(root, "work"))).toStrictEqual([]);
          for (const name of ["models.json", "instructions.md"]) {
            if ((statSync(join(root, name)).mode & 0o777) !== 0o600) expect.unreachable();
            expect(readFileSync(join(root, name), "utf8").includes(TOKEN)).toBe(false);
          }
          break;
        }
      } finally {
        delete process.env.FACTORY_TEST_PARENT;
      }
      const { args, env, cwd } = lastLaunch();
      const off = args.flatMap((arg, at) => (args[at - 1] === "--disable" ? [arg] : []));
      for (const name of ["shell_tool", "unified_exec", "view_image", "apps", "plugins", "hooks", "memories"])
        if (!off.includes(name)) expect.unreachable(name);
      const server = (name: string, url: string, tool: string) =>
        `mcp_servers.${name}={url="${url}",bearer_token_env_var="FACTORY_RUN_TOKEN",enabled_tools=["${tool}"],default_tools_approval_mode="approve",required=true,startup_timeout_sec=30,tool_timeout_sec=7260}`;
      expect(
        args.filter((arg, at) => arg !== "--disable" && args[at - 1] !== "--disable" && arg !== "-c"),
      ).toStrictEqual([
        ...["exec", "--json", "--strict-config", "--ignore-user-config", "--ignore-rules"],
        ...["--skip-git-repo-check", "--no-subagents", "--model", PROFILE.model],
        'model_reasoning_effort="low"',
        'approval_policy="never"',
        'web_search="disabled"',
        "project_doc_max_bytes=0",
        "skills.include_instructions=false",
        "skills.bundled.enabled=false",
        'default_permissions="factory"',
        'permissions.factory.filesystem={":root"="deny",":minimal"="read"}',
        'openai_base_url="https://chatgpt.com/backend-api/codex"',
        "analytics.enabled=false",
        "check_for_update_on_startup=false",
        'history.persistence="none"',
        `model_catalog_json="${join(root, "models.json")}"`,
        `model_instructions_file="${join(root, "instructions.md")}"`,
        server("factory", fake.spec.gatewayUrl, "record_evidence"),
        server("sandbox", fake.spec.workspaceToolsUrl, "read_file"),
        "-",
      ]);
      expect(args.join(" ").includes(TOKEN)).toBe(false);
      // The shell that starts the stand-in adds the last ones itself.
      const added = ["PWD", "SHLVL", "_", "OLDPWD", "__CF_USER_TEXT_ENCODING"];
      const { HOME, USER, LOGNAME } = process.env;
      expect(Object.fromEntries(Object.entries(env).filter(([name]) => !added.includes(name)))).toStrictEqual(
        Object.fromEntries(
          Object.entries({
            ...{ HOME, USER, LOGNAME },
            ...{ PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", TMPDIR: join(root, "tmp"), FACTORY_RUN_TOKEN: TOKEN },
          }).filter(([, value]) => value !== undefined),
        ),
      );
      expect(cwd).toBe(join(root, "work"));
    });

    // Why: the ticket's text must not become an argument, and the model must get the rules and the closed model list.
    it("gives the ticket on standard input, the rules as instructions and a model list without the patch tool", async () => {
      await play({ scenario: "completed" });
      const { input: sent, instructions, catalogue } = fake.given();
      expect(sent).toMatch(
        /^Turn 1, batch "batch-1"\.\n\nObjective:\nDo the work\.\n\nMessage "message-1", labels .*"untrusted":true/,
      );
      expect(lastLaunch().args.join(" ").includes("Do the work.")).toBe(false);
      if (!instructions.startsWith(MODEL.base_instructions)) expect.unreachable();
      if (!instructions.endsWith(fake.spec.prompt)) expect.unreachable();
      const [model, ...others] = JSON.parse(catalogue).models;
      expect(others).toStrictEqual([]);
      if (model.apply_patch_tool_type !== null) expect.unreachable();
      expect(model.experimental_supported_tools).toStrictEqual([]);
      // The faster service uses up the plan sooner.
      if ((model.default_service_tier ?? null) !== null) expect.unreachable();
    });

    // Why: each of these would run something other than what was configured, or give the token away.
    const refused: readonly (readonly [string, Partial<SessionSpec<CodexValues>>, string])[] = [
      ["another model", { profile: { model: "gpt-6-sol", effort: "low" } }, "profile_mismatch"],
      ["no rules", { prompt: " " }, "prompt_missing"],
      ["a gateway on another machine", { gatewayUrl: "https://example.com/mcp" }, "tool_server_url_invalid"],
      ["a name that could lead elsewhere", { workspaceToolsUrl: "http://localhost:1/mcp" }, "tool_server_url_invalid"],
      ["an address with a variable", { gatewayUrl: "http://127.0.0.1/$HOME" }, "tool_server_url_invalid"],
      ["a tool that was not configured", { tools: ["mcp__factory__other"] }, "tools_mismatch"],
      ["a session without a tool", { tools: [] }, "tools_mismatch"],
    ];
    for (const [name, change, reason] of refused)
      it(`refuses ${name}`, async () => {
        await expect(fake.runtime.start({ ...fake.spec, ...change })).rejects.toMatchObject(refusal(reason));
      });

    // Why: a reviewer has fewer tools than were configured, and must not be offered the others.
    it("a session with fewer tools enables only those", async () => {
      await play({ scenario: "called" }, { ...fake.spec, tools: [TOOLS[0]] });
      if (!lastLaunch().args.some((arg) => arg.startsWith("mcp_servers.sandbox=") && arg.includes("enabled_tools=[]")))
        expect.unreachable();
    });

    it("refuses settings that would read as a switch", () => {
      expect(() => fake.open({ profile: { model: "--oss", effort: "low" } })).toThrow(
        expect.objectContaining(refusal("model_invalid")),
      );
      expect(() => fake.open({ profile: { model: "gpt-6-luna", effort: "ultra" } })).toThrow(
        expect.objectContaining(refusal("effort_invalid")),
      );
      expect(() => fake.open({ tools: ["exec_command"] })).toThrow(expect.objectContaining(refusal("tools_invalid")));
    });

    // Why: the wait for the token is long enough for an update to replace the file.
    it("a program file replaced while the token is fetched isn't started", async () => {
      const launched = fake.launches().length;
      const runtime = fake.open({
        runToken: async () => {
          fake.update("0.179.0");
          return TOKEN;
        },
      });
      const last = (await read(await runtime.start(fake.spec))).at(-1);
      if (!(last?.type === "error" && last.detail === "program_changed")) expect.unreachable();
      if (fake.launches().length !== launched) expect.unreachable();
    });
  });

  describe("resume", () => {
    it("continues the thread of the first turn in another folder, with its own token and tools", async () => {
      fake.set({ scenario: "completed" });
      const tokens = [TOKEN, `second-${TOKEN}`];
      const runtime = fake.open({ runToken: async () => tokens.shift() ?? expect.unreachable("a third token") });
      const ref = await startedRef({ ...fake, runtime });
      const first = lastLaunch();
      const spec = { ...fake.spec, runDir: join(fake.root, "runs", "run-2"), tools: [TOOLS[1]] };
      const events = await read(await runtime.resume(ref, spec));
      const { args, env, cwd } = lastLaunch();
      expect(args.slice(-3)).toStrictEqual(["resume", ref.nativeSessionId, "-"]);
      if (first.args.includes("--ephemeral")) expect.unreachable();
      if (!(!args.includes("--ephemeral") && !args.includes("--no-subagents"))) expect.unreachable();
      expect([first.env.FACTORY_RUN_TOKEN, env.FACTORY_RUN_TOKEN]).toStrictEqual([TOKEN, `second-${TOKEN}`]);
      expect([first.cwd, cwd]).toStrictEqual([join(fake.spec.runDir, "work"), join(spec.runDir, "work")]);
      if (!args.some((arg) => arg.startsWith("mcp_servers.factory=") && arg.includes("enabled_tools=[]")))
        expect.unreachable();
      // Why: the program's count includes the first turn, which must not be paid for twice.
      expect(events.find((event) => event.type === "usage")).toStrictEqual({
        type: "usage",
        inputTokens: 5,
        outputTokens: 3,
        cachedTokens: 2,
        quality: "exact",
      });
    });

    it("ignores a resumed failure reporting zeros and keeps the previous counts", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      const usage = { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 };
      fake.set({ scenario: "result", frame: { type: "turn.failed", error: { message: "Quota exceeded." }, usage } });
      const failed = await read(await fake.runtime.resume(ref, fake.spec));
      expect(failed.some((event) => event.type === "usage")).toBe(false);
      fake.set({ scenario: "completed" });
      const next = await read(await fake.runtime.resume(ref, fake.spec));
      expect(next.find((event) => event.type === "usage")).toMatchObject({
        inputTokens: 5,
        cachedTokens: 2,
        outputTokens: 3,
      });
    });

    // Why: the host gives the files to another agent only if it could search everything that the model wrote.
    it("tells what the model wrote after a stop, also one before the turn began", async () => {
      fake.set({
        scenario: "frames",
        list: [{ type: "item.completed", item: { id: "item_1", type: "agent_message", text: "Work" } }],
      });
      const handle = await fake.runtime.start(fake.spec);
      const events: unknown[] = [];
      for await (const event of handle.turn(input)) {
        events.push(event);
        if (event.type === "session.started") {
          await until(() => !alive(lastLaunch().pid), "buffered text");
          await handle.interrupt("stop");
        }
      }
      expect(events).toContainEqual({ type: "assistant.text", text: "Work", dropped: true });
      expect(events.at(-1)).toMatchObject({ type: "error", detail: "interrupted_stop" });
    });

    it("ignores a zero failure while stopping and keeps the baseline for the next turn", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      const handle = await fake.runtime.resume(ref, fake.spec);
      const reports: unknown[] = [];
      await handle.measureUsage?.(async (counts) => {
        reports.push(counts);
      });
      const usage = { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 };
      fake.set({
        scenario: "frames",
        list: [
          { type: "item.completed", item: { id: "item_1", type: "agent_message", text: "Work" } },
          { type: "turn.failed", error: { message: "Quota exceeded." }, usage },
        ],
      });
      for await (const event of handle.turn(input)) {
        if (event.type === "assistant.text") {
          await until(() => !alive(lastLaunch().pid), "buffered result");
          await handle.interrupt("stop");
        }
      }
      expect(reports).toEqual([]);
      fake.set({ scenario: "completed" });
      const next = await read(await fake.runtime.resume(ref, fake.spec));
      expect(next.find((event) => event.type === "usage")).toMatchObject({
        inputTokens: 5,
        cachedTokens: 2,
        outputTokens: 3,
      });
    });

    it("fails when the program answers with another thread", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      fake.set({ scenario: "wrong_session" });
      expect(await read(await fake.runtime.resume(ref, fake.spec))).toStrictEqual([
        { type: "error", errorClass: "fatal", detail: "session_changed" },
      ]);
      await expect(fake.runtime.resume(ref, fake.spec)).rejects.toMatchObject(refusal("session_unknown"));
    });

    it("rejects a thread ID that could be interpreted as a CLI option", async () => {
      expect(await play({ scenario: "invalid_session" })).toStrictEqual([
        { type: "error", errorClass: "fatal", detail: "session_id_invalid" },
      ]);
    });

    it("cannot move a thread to another assignment by editing a returned reference", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      const assignment = "assignment-2" as AssignmentId;
      Object.assign(ref, { assignment });
      await expect(fake.runtime.resume(ref, { ...fake.spec, assignment })).rejects.toMatchObject(
        refusal("session_changed"),
      );
      expect(fake.runtime.sessionRef(ref.nativeSessionId).assignment).toBe(fake.spec.assignment);
    });

    // Why: the thread began with these rules for this assignment, and its ID must come from a turn that ran here.
    it("is refused for other rules, another assignment and an unknown thread", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      for (const change of [{ prompt: "Other rules." }, { assignment: "assignment-2" as AssignmentId }])
        await expect(fake.runtime.resume(ref, { ...fake.spec, ...change })).rejects.toMatchObject(
          refusal("session_changed"),
        );
      await expect(fake.runtime.resume({ ...ref, cliVersion: "1.0.0" }, fake.spec)).rejects.toMatchObject(
        refusal("session_changed"),
      );
      await expect(fake.runtime.resume({ ...ref, nativeSessionId: "--last" }, fake.spec)).rejects.toMatchObject(
        refusal("session_unknown"),
      );
      await expect(fake.open().resume(ref, fake.spec)).rejects.toMatchObject(refusal("session_unknown"));
    });

    it("restores a checkpoint after the connector restarts without recounting usage", async () => {
      fake.set({ scenario: "completed" });
      const ref = await startedRef(fake);
      expect(ref.usage?.inputTokens).toBeGreaterThan(0);
      const reopened = fake.open();
      if (!reopened.restore) expect.unreachable();
      const next = await read(await reopened.restore(structuredClone(ref), fake.spec));
      expect(next[0]).toMatchObject({ type: "session.started", nativeSessionId: ref.nativeSessionId });
      expect(next).toContainEqual(expect.objectContaining({ type: "usage", inputTokens: 5, outputTokens: 3 }));
      expect(next.at(-1)).toMatchObject({ type: "turn.completed" });
      const updated = { ...fake.spec, prompt: "New rules" };
      await expect(reopened.restore(ref, updated)).rejects.toMatchObject(refusal("session_changed"));
      expect((await read(await reopened.restore(ref, updated, true)))[0]).toMatchObject({
        type: "session.started",
        nativeSessionId: ref.nativeSessionId,
      });
      await expect(reopened.restore({ ...ref, cliVersion: "1.0.0" }, updated, true)).rejects.toMatchObject(
        refusal("session_changed"),
      );
    });

    // Why: the host starts a new conversation only when a resume is refused. Otherwise every try would fail the same way.
    for (const [control, detail] of [
      [{ scenario: "conversation-full" }, "conversation_too_long"],
      [
        { scenario: "no_start", text: "Error: thread/resume: thread/resume failed: no rollout found for thread id x" },
        "session_unknown",
      ],
    ] as const)
      it(`isn't tried again after ${detail}`, async () => {
        fake.set({ scenario: "completed" });
        const ref = await startedRef(fake);
        fake.set(control);
        const last = (await read(await fake.runtime.resume(ref, fake.spec))).at(-1);
        expect(last).toStrictEqual({ type: "error", errorClass: "transient", detail });
        await expect(fake.runtime.resume(ref, fake.spec)).rejects.toMatchObject(refusal("session_unknown"));
      });
  });

  describe("the run folder", () => {
    // Why: what is in a folder that was there before is not ours, and a folder open to others could be swapped.
    it("must not exist, in a folder closed to others", async () => {
      const existing = join(fake.root, "existing");
      const open = join(fake.root, "open");
      for (const path of [existing, open]) mkdirSync(path);
      chmodSync(open, 0o777);
      for (const runDir of [existing, join(open, "run")]) {
        const events = await play({ scenario: "completed" }, { ...fake.spec, runDir });
        expect(events).toStrictEqual([{ type: "error", errorClass: "fatal", detail: "run_folder_unusable" }]);
      }
      if (!existsSync(existing)) expect.unreachable();
    });

    // Why: the next run must not start on what was left, and an error must not name private paths.
    it("that can't be removed is told by a code", async () => {
      const last = (await play({ scenario: "locks" })).at(-1);
      chmodSync(join(fake.spec.runDir, "a-locked"), 0o700);
      rmSync(fake.spec.runDir, { recursive: true });
      expect(last).toStrictEqual({ type: "error", errorClass: "fatal", detail: "run_folder_left_behind" });
    });
  });

  describe("a turn that can't begin says why", () => {
    it("for want of a usable token", async () => {
      const answers: readonly (readonly [() => Promise<string>, string])[] = [
        [async () => "short", "run_token_invalid"],
        [() => Promise.reject(new Error("no token for /private/run")), "runtime_failed"],
        [() => Promise.reject(new RuntimeFault("fatal", "run_ended")), "run_ended"],
      ];
      for (const [runToken, detail] of answers) {
        const runtime = fake.open({ runToken });
        const events = await read(await runtime.start(fake.spec));
        expect(events).toStrictEqual([{ type: "error", errorClass: "fatal", detail }]);
      }
    });

    for (const [change, detail] of [
      [{ outputSchema: "schema-1" }, "output_schema_unsupported"],
      [{ objective: { ref: "o", text: " " } }, "objective_missing"],
    ] as const)
      it(`for what was asked: ${detail}`, async () => {
        const events = await read(await fake.runtime.start(fake.spec), { ...input, ...change });
        expect(events).toStrictEqual([{ type: "error", errorClass: "fatal", detail }]);
      });
  });

  describe("stopping", () => {
    // Why: an update can leave a program that hangs. A handle that is closed must not leave it running.
    it("ends the short questions to the program too", async () => {
      const handle = await fake.runtime.start(fake.spec);
      const asked = fake.children().length;
      fake.set({ leaks: ["versionHangs"] });
      const events = read(handle);
      await until(() => fake.children().length > asked, "the question");
      await handle.interrupt("stop");
      expect(fake.children().filter(alive)).toStrictEqual([]);
      fake.set({ leaks: [] });
      expect(await events).toStrictEqual([{ type: "error", errorClass: "transient", detail: "interrupted_stop" }]);
    });

    // Why: a stop is an everyday end, but what stayed on this machine is not. The host must hear it both ways.
    it("doesn't hide a folder that a short question left", async () => {
      const handle = await fake.runtime.start(fake.spec);
      const asked = fake.children().length;
      fake.set({ leaks: ["versionHangs", "versionLocks"] });
      const events = read(handle);
      await until(() => fake.children().length > asked, "the question");
      const stopped = handle.interrupt("stop");
      await expect(stopped).rejects.toMatchObject(refusal("run_folder_left_behind"));
      fake.set({ leaks: [] });
      fake.unlock();
      expect(await events).toStrictEqual([{ type: "error", errorClass: "fatal", detail: "run_folder_left_behind" }]);
    });

    // A process that no signal ends can't be made here, so the system's signals to a group do nothing for a while.
    it("doesn't hide a process that a short question left", async () => {
      const handle = await fake.runtime.start(fake.spec);
      const asked = fake.children().length;
      fake.set({ leaks: ["versionHangs"] });
      const events = read(handle);
      await until(() => fake.children().length > asked, "the question");
      await fake.withoutSignals(async () => {
        await expect(handle.interrupt("stop")).rejects.toMatchObject(refusal("process_left_behind"));
        expect(await events).toStrictEqual([{ type: "error", errorClass: "fatal", detail: "process_left_behind" }]);
      });
      fake.set({ leaks: [] });
    }, 30_000);

    it("a line that is too long ends the turn", async () => {
      const last = (await play({ scenario: "long_frame" })).at(-1);
      expect(last).toStrictEqual({ type: "error", errorClass: "fatal", detail: "frame_too_large" });
    });

    for (const [scenario, reason] of [
      ["hold", "stop"],
      // Ignores the interrupt, and so does its child, which could go on working for a run that is over.
      ["stubborn", "deadline"],
    ] as const)
      it(`${scenario}: ends the program and says why`, async () => {
        fake.set({ scenario });
        const handle = await fake.runtime.start(fake.spec);
        const events: Events = [];
        for await (const event of handle.turn(input)) {
          events.push(event);
          if (event.type === "session.started") void handle.interrupt(reason);
        }
        expect(events.at(-1)).toStrictEqual({
          type: "error",
          errorClass: "transient",
          detail: `interrupted_${reason}`,
        });
      });

    // Why: the token comes from another service, which may never answer.
    it("reaches a turn that waits for its token", async () => {
      const asked = Promise.withResolvers<void>();
      const runtime = fake.open({
        runToken: () => {
          asked.resolve();
          return new Promise(() => {});
        },
      });
      const handle = await runtime.start(fake.spec);
      const events = read(handle);
      await asked.promise;
      await handle.interrupt("stop");
      expect(await events).toStrictEqual([{ type: "error", errorClass: "transient", detail: "interrupted_stop" }]);
    });

    it("a program that stays after its result is stopped, and that is no success", async () => {
      const setTimeout = timers.setTimeout.bind(timers);
      const clock = spyOn(timers, "setTimeout").mockImplementation((ms, value, options) =>
        ms === 5000 ? timers.setImmediate(value, options) : setTimeout(ms, value, options),
      );
      try {
        const last = (await play({ scenario: "lingers" })).at(-1);
        expect(last).toMatchObject({ type: "error", detail: "exit_mismatch" });
      } finally {
        clock.mockRestore();
      }
    });
  });
});
