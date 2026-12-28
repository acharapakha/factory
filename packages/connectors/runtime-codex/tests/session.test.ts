// Sessions through the port, on a stand-in for the program that plays cleaned recordings of the real one.

import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, describe, test } from "node:test";
import type { CodexValues } from "@acharapakha/factory-connectors/runtime-codex";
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

// Both installations stay for the whole file: each check takes a second, and a session doesn't change it.
let fake: Installed;
let withdrawals = 0;
let shared: Installed | undefined;
before(async () => {
  shared = install();
  assert.equal((await shared.probe()).outcome, "isolated");
  fake = install(() => withdrawals++);
  assert.equal((await fake.probe()).outcome, "isolated");
});
after(() => {
  // The last one gives the home back that was there before.
  fake?.dispose();
  shared?.dispose();
});

// Why: the port's own rules for every connector, over real processes and pipes.
// Why: the program shows nothing while its model thinks. Without its own limit the host would stop good work.
test("the runtime allows far more quiet time than the longest real thought", () => {
  const longestMs = 544_000;
  assert.ok((fake.runtime.quietMs ?? 0) >= 3 * longestMs);
});

workerRuntimeConformance("codex", async () => {
  const installed = shared ?? assert.fail("the check did not pass");
  installed.set({ scenario: "completed", text: DECEPTIVE_TEXT });
  const count = () => installed.launches().length;
  const opened = count();
  let armed = opened;
  return {
    runtime: installed.runtime,
    spec: installed.spec,
    resumes: false,
    ref: undefined,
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
  assert.equal(existsSync(fake.spec.runDir), false, "the run folder is still there");
  assert.deepEqual(
    fake.launches().filter((launch) => alive(launch.pid)),
    [],
  );
  assert.deepEqual(fake.children().filter(alive), []);
});

async function read(handle: SessionHandle<CodexValues>, given: TurnInput<CodexValues> = input): Promise<Events> {
  const events: Events = [];
  for await (const event of handle.turn(given)) events.push(event);
  return events;
}

async function play(control: Partial<Control>, spec: SessionSpec<CodexValues> = fake.spec): Promise<Events> {
  fake.set(control);
  return read(await fake.runtime.start(spec));
}

const lastLaunch = () => fake.launches().at(-1) ?? assert.fail("nothing was launched");

describe("recordings of the real program", () => {
  test("a turn calls a tool through its script and completes", async () => {
    // The recording has no reasoning item. Insert one before the script begins.
    const events = await play({ scenario: "reasoning" });
    assert.deepEqual(events.slice(0, 1), [
      { type: "session.started", nativeSessionId: "01a2b44f-0000-7000-8000-00000000000a", cliVersion: "0.179.0" },
    ]);
    // The script itself is no tool call: only what it calls counts. Cached input is part of the input.
    assert.deepEqual(events.slice(1), [
      { type: "working" },
      { type: "tool.requested", tool: "mcp__factory__record_evidence", callId: "item_1" },
      { type: "tool.completed", tool: "mcp__factory__record_evidence", callId: "item_1", status: "ok" },
      { type: "assistant.text", text: "heron" },
      { type: "usage", inputTokens: 4899, outputTokens: 74, cachedTokens: 2392, cacheWriteTokens: 0, quality: "exact" },
      { type: "turn.completed", stopReason: "end" },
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
    test(`${scenario} ends with its own cause`, async () => {
      assert.deepEqual((await play({ scenario })).at(-1), end);
    });

  // Why: models make up names. The check saw the program refuse these, so the turn may go on.
  test("a call of a tool that the check saw refused is recorded as denied", async () => {
    const events = await play({ scenario: "stray-tools" });
    const ended = events.flatMap((event) => (event.type === "tool.completed" ? [[event.tool, event.status]] : []));
    assert.deepEqual(ended, [
      ["shell", "denied"],
      ["apply_patch", "denied"],
    ]);
    assert.equal(events.at(-1)?.type, "turn.completed");
  });
});

// Why: a limit can follow paid input. Only the counts the program supplies belong in the report.
test("a failed turn reports measured input before the limit, including cache writes when known", async () => {
  const failed = { type: "turn.failed", error: { message: "Quota exceeded." } };
  const limit = { type: "turn.limit", kind: "quota", resetsAt: null, detail: "provider_limit" };
  const counts = { input_tokens: 9, cached_input_tokens: 3, output_tokens: 0 };
  for (const written of [2, undefined]) {
    const usage = { ...counts, cache_write_input_tokens: written };
    const events = await play({ scenario: "result", frame: { ...failed, usage } });
    assert.deepEqual(events.slice(1), [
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
  assert.deepEqual((await play({ scenario: "result", frame: { ...failed, usage } })).slice(1), [limit]);
});

describe("the program did something it must not", () => {
  const stray = (tool: string) => ({ type: "item.completed", item: { id: "item_3", type: "tool_call", tool } });
  const own = { id: "item_3", type: "mcp_tool_call", tool: "x", status: "in_progress" };
  // Why: a tool of the host may have run, so neither this turn nor the check can be trusted any more.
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
    ["a tool that no check has tried", { scenario: "unknown_frame", frame: stray("brand_new") }],
    [
      "a third tool server",
      { scenario: "unknown_frame", frame: { type: "item.started", item: { ...own, server: "x" } } },
    ],
    [
      "another tool of ours",
      { scenario: "unknown_frame", frame: { type: "item.started", item: { ...own, server: "factory" } } },
    ],
  ] satisfies readonly (readonly [string, Partial<Control>])[])
    test(`${name}: the turn fails and the pass is gone`, async () => {
      const before = withdrawals;
      const last = (await play(control)).at(-1);
      assert.deepEqual(last, { type: "error", errorClass: "adapter_incompatible", detail: "host_tool_answered" });
      assert.equal(withdrawals, before + 1);
      assert.deepEqual(await fake.runtime.health(), { status: "unavailable", checkId: "codex.check_missing" });
      await assert.rejects(fake.runtime.start(fake.spec), refusal("check_missing"));
      assert.equal((await fake.probe()).outcome, "isolated");
    });

  // Why: the name shows which line ended the ticket. It is stored, so nothing else of the line may be in it.
  for (const [frame, detail] of [
    [{ type: "item.completed", item: { type: "new_thing", text: "secret" } }, "unknown_frame_item_completed_new_thing"],
    [{ type: "a secret/../path" }, "unknown_frame"],
    [{ type: "item.completed", item: { type: "hook_prompt" } }, "hook_ran"],
  ] as const)
    test(`an unknown line ends the turn: ${detail}`, async () => {
      const last = (await play({ scenario: "unknown_frame", frame })).at(-1);
      assert.deepEqual(last, { type: "error", errorClass: "adapter_incompatible", detail });
    });
});

// Why: the host pairs what was asked for with what came of it by name and ID.
describe("lines about a refused call that don't fit together end the turn", () => {
  const line = (type: string, tool: string) => ({ type, item: { id: "item_3", type: "tool_call", tool } });
  const begun = line("item.started", "shell");
  for (const [name, list, detail] of [
    ["another name at the end", [begun, line("item.completed", "apply_patch")], "answer_without_call"],
    ["begun twice", [begun, begun], "call_repeated"],
  ] as const)
    test(name, async () => {
      const last = (await play({ scenario: "frames", list })).at(-1);
      assert.deepEqual(last, { type: "error", errorClass: "adapter_incompatible", detail });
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
    test(detail, async () => {
      assert.deepEqual(await play({ scenario: "no_start", text }), [{ type: "error", errorClass, detail }]);
    });
});

// Why: a program that complains without end must not fill the host's memory. What is cut off is not looked at.
test("only the beginning of a complaint is read", async () => {
  const text = "Error: required MCP servers failed to initialize";
  assert.deepEqual(await play({ scenario: "long_complaint", text }), [
    { type: "error", errorClass: "transient", detail: "output_ended_early" },
  ]);
});

describe("the start", () => {
  // Why: this is the whole list. An argument or a variable more could open a route that no check has seen.
  test("has exactly the closed arguments and the allowed variables, and the token in one variable", async () => {
    process.env.FACTORY_TEST_PARENT = "secret";
    fake.set({ scenario: "hold" });
    const root = fake.spec.runDir;
    const handle = await fake.runtime.start(fake.spec);
    try {
      for await (const _event of handle.turn(input)) {
        assert.equal(statSync(root).mode & 0o777, 0o700);
        assert.deepEqual(readdirSync(join(root, "work")), []);
        for (const name of ["models.json", "instructions.md"]) {
          assert.equal(statSync(join(root, name)).mode & 0o777, 0o600);
          assert.equal(readFileSync(join(root, name), "utf8").includes(TOKEN), false);
        }
        break;
      }
    } finally {
      delete process.env.FACTORY_TEST_PARENT;
    }
    const { args, env, cwd } = lastLaunch();
    const off = args.flatMap((arg, at) => (args[at - 1] === "--disable" ? [arg] : []));
    for (const name of ["shell_tool", "unified_exec", "view_image", "apps", "plugins", "hooks", "memories"])
      assert.ok(off.includes(name), name);
    const server = (name: string, url: string, tool: string) =>
      `mcp_servers.${name}={url="${url}",bearer_token_env_var="FACTORY_RUN_TOKEN",enabled_tools=["${tool}"],default_tools_approval_mode="approve",required=true,startup_timeout_sec=30,tool_timeout_sec=7260}`;
    assert.deepEqual(
      args.filter((arg, at) => arg !== "--disable" && args[at - 1] !== "--disable" && arg !== "-c"),
      [
        ...["exec", "--json", "--strict-config", "--ignore-user-config", "--ignore-rules"],
        ...["--skip-git-repo-check", "--no-subagents", "--ephemeral", "--model", PROFILE.model],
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
      ],
    );
    assert.equal(args.join(" ").includes(TOKEN), false);
    // The shell that starts the stand-in adds the last ones itself.
    const added = ["PWD", "SHLVL", "_", "OLDPWD", "__CF_USER_TEXT_ENCODING"];
    const { HOME, USER, LOGNAME } = process.env;
    assert.deepEqual(
      Object.fromEntries(Object.entries(env).filter(([name]) => !added.includes(name))),
      Object.fromEntries(
        Object.entries({
          ...{ HOME, USER, LOGNAME },
          ...{ PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", TMPDIR: join(root, "tmp"), FACTORY_RUN_TOKEN: TOKEN },
        }).filter(([, value]) => value !== undefined),
      ),
    );
    assert.equal(cwd, join(root, "work"));
  });

  // Why: the ticket's text must not become an argument, and the model must get the rules and the closed model list.
  test("gives the ticket on standard input, the rules as instructions and a model list without the patch tool", async () => {
    await play({ scenario: "completed" });
    const { input: sent, instructions, catalogue } = fake.given();
    assert.match(
      sent,
      /^Turn 1, batch "batch-1"\.\n\nObjective:\nDo the work\.\n\nMessage "message-1", labels .*"untrusted":true/,
    );
    assert.equal(lastLaunch().args.join(" ").includes("Do the work."), false);
    assert.ok(instructions.startsWith(MODEL.base_instructions));
    assert.ok(instructions.endsWith(fake.spec.prompt));
    const [model, ...others] = JSON.parse(catalogue).models;
    assert.deepEqual(others, []);
    assert.equal(model.apply_patch_tool_type, null);
    assert.deepEqual(model.experimental_supported_tools, []);
    // The faster service uses up the plan sooner.
    assert.equal(model.default_service_tier ?? null, null);
  });

  // Why: each of these would run something other than what was checked, or give the token away.
  const refused: readonly (readonly [string, Partial<SessionSpec<CodexValues>>, string])[] = [
    ["another model", { profile: { model: "gpt-6-sol", effort: "low" } }, "profile_not_checked"],
    ["no rules", { prompt: " " }, "prompt_missing"],
    ["a gateway on another machine", { gatewayUrl: "https://example.com/mcp" }, "tool_server_url_invalid"],
    ["a name that could lead elsewhere", { workspaceToolsUrl: "http://localhost:1/mcp" }, "tool_server_url_invalid"],
    ["an address with a variable", { gatewayUrl: "http://127.0.0.1/$HOME" }, "tool_server_url_invalid"],
    ["a tool that was not checked", { tools: ["mcp__factory__other"] }, "tools_not_checked"],
    ["a session without a tool", { tools: [] }, "tools_not_checked"],
  ];
  for (const [name, change, reason] of refused)
    test(`refuses ${name}`, async () => {
      await assert.rejects(fake.runtime.start({ ...fake.spec, ...change }), refusal(reason));
    });

  // Why: a reviewer has fewer tools than were checked, and must not be offered the others.
  test("a session with fewer tools enables only those", async () => {
    await play({ scenario: "called" }, { ...fake.spec, tools: [TOOLS[0]] });
    assert.ok(
      lastLaunch().args.some((arg) => arg.startsWith("mcp_servers.sandbox=") && arg.includes("enabled_tools=[]")),
    );
  });

  test("refuses settings that would read as a switch", () => {
    assert.throws(() => fake.open({ profile: { model: "--oss", effort: "low" } }), refusal("model_invalid"));
    assert.throws(() => fake.open({ profile: { model: "gpt-6-luna", effort: "ultra" } }), refusal("effort_invalid"));
    assert.throws(() => fake.open({ tools: ["exec_command"] }), refusal("tools_invalid"));
  });

  // Why: the user may write rules of their own long after the check.
  test("looks for the user's rules again before each turn", async () => {
    const launched = fake.launches().length;
    const rules = join(fake.home, ".codex", "AGENTS.md");
    writeFileSync(rules, "");
    const ruled = (await play({})).at(-1);
    rmSync(rules);
    assert.ok(ruled?.type === "error" && ruled.detail === "user_rules_present");
    assert.equal(fake.launches().length, launched);
  });

  // Why: the wait for the token is long enough for an update to replace the file.
  test("a program file replaced while the token is fetched isn't started", async () => {
    const launched = fake.launches().length;
    const runtime = fake.open({
      runToken: async () => {
        fake.update("0.179.0");
        return TOKEN;
      },
    });
    await runtime.probe(await fake.request());
    const last = (await read(await runtime.start(fake.spec))).at(-1);
    assert.ok(last?.type === "error" && last.detail === "program_changed");
    assert.equal(fake.launches().length, launched);
    assert.equal((await fake.probe()).outcome, "isolated");
  });
});

describe("the run folder", () => {
  // Why: what is in a folder that was there before is not ours, and a folder open to others could be swapped.
  test("must not exist, in a folder closed to others", async () => {
    const existing = join(fake.root, "existing");
    const open = join(fake.root, "open");
    for (const path of [existing, open]) mkdirSync(path);
    chmodSync(open, 0o777);
    for (const runDir of [existing, join(open, "run")]) {
      const events = await play({ scenario: "completed" }, { ...fake.spec, runDir });
      assert.deepEqual(events, [{ type: "error", errorClass: "fatal", detail: "run_folder_unusable" }]);
    }
    assert.ok(existsSync(existing));
  });

  // Why: the next run must not start on what was left, and an error must not name private paths.
  test("that can't be removed is told by a code", async () => {
    const last = (await play({ scenario: "locks" })).at(-1);
    chmodSync(join(fake.spec.runDir, "a-locked"), 0o700);
    rmSync(fake.spec.runDir, { recursive: true });
    assert.deepEqual(last, { type: "error", errorClass: "fatal", detail: "run_folder_left_behind" });
  });
});

describe("a turn that can't begin says why", () => {
  test("for want of a usable token", async () => {
    const answers: readonly (readonly [() => Promise<string>, string])[] = [
      [async () => "short", "run_token_invalid"],
      [() => Promise.reject(new Error("no token for /private/run")), "runtime_failed"],
      [() => Promise.reject(new RuntimeFault("fatal", "run_ended")), "run_ended"],
    ];
    for (const [runToken, detail] of answers) {
      const runtime = fake.open({ runToken });
      await runtime.probe(await fake.request());
      const events = await read(await runtime.start(fake.spec));
      assert.deepEqual(events, [{ type: "error", errorClass: "fatal", detail }]);
    }
  });

  for (const [change, detail] of [
    [{ outputSchema: "schema-1" }, "output_schema_unsupported"],
    [{ objective: { ref: "o", text: " " } }, "objective_missing"],
  ] as const)
    test(`for what was asked: ${detail}`, async () => {
      const events = await read(await fake.runtime.start(fake.spec), { ...input, ...change });
      assert.deepEqual(events, [{ type: "error", errorClass: "fatal", detail }]);
    });
});

describe("stopping", () => {
  // Why: an update can leave a program that hangs. A handle that is closed must not leave it running.
  test("ends the short questions to the program too", async () => {
    const handle = await fake.runtime.start(fake.spec);
    const asked = fake.children().length;
    fake.set({ leaks: ["versionHangs"] });
    const events = read(handle);
    await until(() => fake.children().length > asked, "the question");
    const begun = Date.now();
    await handle.interrupt("stop");
    // By itself the question would end after 20 seconds.
    assert.ok(Date.now() - begun < 12_000);
    assert.deepEqual(fake.children().filter(alive), []);
    fake.set({ leaks: [] });
    assert.deepEqual(await events, [{ type: "error", errorClass: "transient", detail: "interrupted_stop" }]);
  });

  // Why: a stop is an everyday end, but what stayed on this machine is not. The host must hear it both ways.
  test("doesn't hide a folder that a short question left", async () => {
    const handle = await fake.runtime.start(fake.spec);
    const asked = fake.children().length;
    fake.set({ leaks: ["versionHangs", "versionLocks"] });
    const events = read(handle);
    await until(() => fake.children().length > asked, "the question");
    const stopped = handle.interrupt("stop");
    await assert.rejects(stopped, refusal("run_folder_left_behind"));
    fake.set({ leaks: [] });
    fake.unlock();
    assert.deepEqual(await events, [{ type: "error", errorClass: "fatal", detail: "run_folder_left_behind" }]);
  });

  // A process that no signal ends can't be made here, so the system's signals to a group do nothing for a while.
  test("doesn't hide a process that a short question left", { timeout: 30_000 }, async () => {
    const handle = await fake.runtime.start(fake.spec);
    const asked = fake.children().length;
    fake.set({ leaks: ["versionHangs"] });
    const events = read(handle);
    await until(() => fake.children().length > asked, "the question");
    await fake.withoutSignals(async () => {
      await assert.rejects(handle.interrupt("stop"), refusal("process_left_behind"));
      assert.deepEqual(await events, [{ type: "error", errorClass: "fatal", detail: "process_left_behind" }]);
    });
    fake.set({ leaks: [] });
  });

  test("a process outside the group can't keep the turn open", async () => {
    const last = (await play({ scenario: "escapes" })).at(-1);
    for (const pid of fake.children().filter(alive)) process.kill(pid, "SIGKILL");
    await until(() => !fake.children().some(alive), "the end of the stranger");
    assert.deepEqual(last, { type: "error", errorClass: "fatal", detail: "process_left_behind" });
  });

  test("a line that is too long ends the turn", async () => {
    const last = (await play({ scenario: "long_frame" })).at(-1);
    assert.deepEqual(last, { type: "error", errorClass: "fatal", detail: "frame_too_large" });
  });

  for (const [scenario, reason] of [
    ["hold", "stop"],
    // Ignores the interrupt, and so does its child, which could go on working for a run that is over.
    ["stubborn", "deadline"],
  ] as const)
    test(`${scenario}: ends the program and says why`, async () => {
      fake.set({ scenario });
      const handle = await fake.runtime.start(fake.spec);
      const events: Events = [];
      for await (const event of handle.turn(input)) {
        events.push(event);
        if (event.type === "session.started") void handle.interrupt(reason);
      }
      assert.deepEqual(events.at(-1), { type: "error", errorClass: "transient", detail: `interrupted_${reason}` });
    });

  // Why: the token comes from another service, which may never answer.
  test("reaches a turn that waits for its token", async () => {
    const asked = Promise.withResolvers<void>();
    const runtime = fake.open({
      runToken: () => {
        asked.resolve();
        return new Promise(() => {});
      },
    });
    await runtime.probe(await fake.request());
    const handle = await runtime.start(fake.spec);
    const events = read(handle);
    await asked.promise;
    await handle.interrupt("stop");
    assert.deepEqual(await events, [{ type: "error", errorClass: "transient", detail: "interrupted_stop" }]);
  });

  test("a program that stays after its result is stopped, and that is no success", async () => {
    const last = (await play({ scenario: "lingers" })).at(-1);
    assert.ok(last?.type === "error" && last.detail === "exit_mismatch");
  });
});
