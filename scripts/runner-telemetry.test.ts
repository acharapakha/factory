import { afterEach, describe, expect, it, jest } from "bun:test";
import { EventEmitter } from "node:events";
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env as environment } from "node:process";
import "@acharapakha/factory-testkit-processes";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { runnerTracing, type TraceMessage, type TraceWorker } from "../apps/runner/src/bindings/tracing.ts";
import { ACCOUNT, KEY, machineFiles } from "../apps/runner/tests/machine-programs.ts";
import { ok } from "../packages/contracts/kernel/src/index.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import { validateFence, validateLogicalTurn } from "../packages/contracts/src/index.ts";
import {
  callTool,
  execution,
  fixtureHost,
  raw,
  teardown,
  text,
  turn,
} from "../packages/features/session/tests/host-fixture.ts";
import {
  initTelemetry,
  registerExactRedactionToken,
  type TelemetryHandle,
  withGenAiSpan,
} from "../packages/platform/otel/src/index.ts";
import { type EngineRun, openScanner, scanExact } from "../packages/platform/scan/src/index.ts";

import { closeSessionHostStandIns, gitPrograms, memoryHttp } from "./session-host-stand-ins.ts";

let testCleanups = new AsyncDisposableStack();

type TraceExporter = NonNullable<Parameters<typeof initTelemetry>[1]>;
type ExportedSpans = Parameters<ReturnType<TraceExporter>["export"]>[0];

function collector({
  stallOnClose = false,
  build = "build-1",
  onExport,
}: {
  stallOnClose?: boolean;
  build?: string;
  onExport?: (spans: ExportedSpans) => void;
} = {}) {
  memoryHttp();
  const { env } = machineFiles(testCleanups);
  const configured = {
    ...env,
    FACTORY_WORKFLOW_BUILD: build,
    FACTORY_OTLP_TRACES_URL: "http://127.0.0.1:4318/v1/traces",
  };
  parseRunnerConfig(configured);
  const settings = parseHostSettings(configured);
  writeFileSync(settings.scanner, "scanner stand-in", { mode: 0o700 });
  const scans: string[] = [];
  async function gitleaks({ args, input }: EngineRun) {
    expect(args).toContain("--report-format=json");
    expect(args).toContain("--report-path=-");
    scans.push(Buffer.from(input).toString());
    return ok(Buffer.from("[]"));
  }
  const requests: string[] = [];
  const exported = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<string>();
  const messages: TraceMessage[] = [];
  const terminated = jest.fn();
  const start = (): TraceWorker => {
    const events = new EventEmitter();
    const permanent = new DisposableStack();
    const tokens = new Map<number, DisposableStack>();
    const spans = new Map<number, (failed: boolean) => Promise<void>>();
    let telemetry: TelemetryHandle | undefined;
    let closing: Promise<void> | undefined;
    let queue = Promise.resolve();

    function stop() {
      closing ??= (async () => {
        permanent.dispose();
        for (const token of tokens.values()) token.dispose();
        await telemetry?.shutdown();
        if (!stallOnClose) events.emit("exit");
      })();
      return closing;
    }

    async function receive(event: TraceMessage) {
      switch (event.kind) {
        case "open": {
          if (!existsSync(event.scanner)) return stop();
          const copy = mkdtempSync(join(event.folder, "scanner-"));
          const executable = join(copy, "gitleaks");
          writeFileSync(executable, "scanner stand-in", { mode: 0o500 });
          chmodSync(copy, 0o500);
          const scanner = await openScanner(
            { binaryPath: event.scanner },
            {
              executable: async () => ok(executable),
              run: gitleaks,
            },
          );
          if (!scanner.ok) return stop();
          permanent.defer(registerExactRedactionToken("runner-key", Buffer.from(event.key)));
          for (const [index, account] of event.accounts.entries()) {
            permanent.defer(registerExactRedactionToken(`account-${index}`, { asciiCaseInsensitive: account }));
          }
          const initialized = initTelemetry(
            {
              serviceName: "runner",
              servingBuild: event.build,
              deploymentEnv: "local",
              captureContent: false,
              traces: { mode: "otlp_http", url: event.url },
              logs: { mode: "disabled" },
              metrics: { mode: "disabled" },
              scanner: scanner.value,
            },
            () => ({
              export(spans, done) {
                requests.push(JSON.stringify(spans));
                onExport?.(spans);
                exported.resolve();
                done({ code: 0 });
              },
              async shutdown() {},
            }),
          );
          if (!initialized.ok) return stop();
          telemetry = initialized.value;
          opened.resolve(executable);
          break;
        }
        case "protect": {
          using held = new DisposableStack();
          for (const [index, value] of event.values.entries()) {
            held.defer(registerExactRedactionToken(`value-${event.id}-${index}`, Buffer.from(value)));
          }
          tokens.set(event.id, held.move());
          break;
        }
        case "release":
          tokens.get(event.id)?.dispose();
          tokens.delete(event.id);
          break;
        case "start": {
          const ended = Promise.withResolvers<boolean>();
          const span = withGenAiSpan("session.turn", event.attrs, async () => {
            if (await ended.promise) throw new Error("turn failed");
          }).catch(() => {});
          spans.set(event.id, (failed) => {
            ended.resolve(failed);
            return span;
          });
          break;
        }
        case "end":
          await spans.get(event.id)?.(event.failed);
          spans.delete(event.id);
          break;
        case "close":
          for (const end of spans.values()) await end(true);
          return stop();
        case "lost":
          return stop();
      }
      events.emit("message");
    }

    return {
      once: (event, listener) => events.once(event, listener),
      on: (event, listener) => events.on(event, listener),
      unref() {},
      postMessage(event) {
        messages.push(event);
        queue = queue.then(async () => {
          if (closing) return;
          try {
            await receive(event);
          } catch (error) {
            events.emit("error", error);
            await stop();
          }
        });
      },
      async terminate() {
        terminated();
        await stop();
        events.emit("exit");
        return 1;
      },
    };
  };
  return { requests, scans, settings, start, opened: opened.promise, exported: exported.promise, messages, terminated };
}

/** Everything that the runner and its trace worker leave in the temporary folder. */
function temporary() {
  const before = environment.TMPDIR;
  const folder = mkdtempSync(join(tmpdir(), "telemetry-test-"));
  environment.TMPDIR = folder;
  testCleanups.defer(() => {
    if (before === undefined) delete environment.TMPDIR;
    else environment.TMPDIR = before;
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

interface StoredSpan {
  traceID: string;
  spanID: string;
  operationName: string;
  tags: { key: string; value: unknown }[];
}

function traceStore() {
  const bodies: Buffer[] = [];
  const traces = new Map<string, StoredSpan[]>();
  return {
    bodies,
    receive(spans: ExportedSpans) {
      bodies.push(
        Buffer.from(
          JSON.stringify(
            spans.map((span) => ({
              ...span,
              context: span.spanContext(),
              resource: span.resource.attributes,
            })),
          ),
        ),
      );
      for (const span of spans) {
        const { traceId, spanId } = span.spanContext();
        const records = traces.get(traceId) ?? [];
        records.push({
          traceID: traceId,
          spanID: spanId,
          operationName: span.name,
          tags: Object.entries(span.attributes).map(([key, value]) => ({ key, value })),
        });
        traces.set(traceId, records);
      }
    },
    lookup(traceId: string) {
      return traces.get(traceId) ?? [];
    },
  };
}

async function turns(settings: ReturnType<typeof collector>["settings"], start: () => TraceWorker) {
  await using lifetime = new AsyncDisposableStack();
  const f = fixtureHost(undefined, undefined, undefined, testCleanups);
  Object.assign(f.options, runnerTracing(settings, lifetime, start)(KEY, f.options.accountEmails));
  // An unrecognized model could itself be encoded content in an otherwise allowed attribute.
  const profile = f.options.profiles.profile;
  if (!profile) expect.unreachable();
  f.launch.model = Buffer.from(text.objective).toString("base64url");
  f.options.profiles = { profile: { ...profile, model: f.launch.model } };

  const message = {
    deliveryId: "delivery",
    body: "private message",
    labels: { untrusted: false, sensitive: true, uSources: [], sSources: ["owner"] },
  };
  const content = { ...text, messages: [message] };
  f.options.readTurn = async (input) => ({ execution: input, content });
  const request = { ...execution, deliveryIds: [message.deliveryId], turnContentDigest: digest(content) };
  f.options.proxy = { containerId: "proxy", settingsFile: join(f.root, "settings.json") };
  f.options.repository = async () => ({ path: f.workspace, hosts: ["registry.npmjs.org"] });
  f.state.head = "1".repeat(40);
  f.launch.workspace = { repository: "repo", baseRevision: f.state.head };

  const path = "private-notes.txt";
  const command = `cat ${path}`;
  const file = "private file contents";
  const { exec } = f.options.containers;
  f.options.containers.exec = async (id, owner, spec, ...rest) => {
    const result = await exec(id, owner, spec, ...rest);
    if (!result.ok || !spec.argv.includes(command)) return result;
    const stdout = (async function* () {
      yield Buffer.from(file);
    })();
    return { ok: true, value: { ...result.value, stdout } };
  };
  const nativeSessionId = "private-session";
  const callId = "private-call";
  const tool = "mcp__sandbox__run";
  const detail = "private_failure";
  f.state.turn = async function* (input) {
    yield { type: "session.started", nativeSessionId, cliVersion: f.pins.cliVersion };
    if (input.sequence === 1) {
      yield { type: "tool.requested", tool, callId };
      if (!(await callTool(f, command)).includes(file)) expect.unreachable();
      yield { type: "tool.completed", tool, callId, status: "ok" };
      yield { type: "assistant.text", text: raw };
      yield { type: "turn.completed", stopReason: "waiting" };
    } else {
      yield { type: "error", errorClass: "transient", detail };
    }
  };

  const host = await f.open();
  const { tokenHash } = await host.ready();
  try {
    if ((await host.run(request)).variant !== "completed") expect.unreachable();
    await expect(host.run({ ...request, logicalTurn: turn(2) })).rejects.toMatchObject({ type: "turn_lost" });
  } finally {
    await host.end();
  }
  const proxy = f.sandboxes[0]?.env?.HTTPS_PROXY;
  if (!(proxy && f.state.token)) expect.unreachable();
  return [
    KEY,
    ...f.options.accountEmails,
    f.state.token,
    tokenHash.slice(7),
    new URL(proxy).username,
    f.launch.rules,
    text.objective,
    message.body,
    raw,
    nativeSessionId,
    callId,
    tool,
    path,
    command,
    file,
    detail,
  ];
}

describe("runner telemetry", () => {
  afterEach(async () => {
    const pending = testCleanups.move();
    testCleanups = new AsyncDisposableStack();
    try {
      await pending.disposeAsync();
    } finally {
      try {
        closeSessionHostStandIns();
      } finally {
        jest.useRealTimers();
      }
    }
  });

  // Even attempts that never get a turn must give back their exact matches. Replay must not start another span.
  it("runner shutdown exports one checked turn after more attempts than the redaction limit", async () => {
    const { requests, scans, settings, start } = collector();
    const f = fixtureHost(undefined, undefined, undefined, testCleanups);
    {
      await using lifetime = new AsyncDisposableStack();
      Object.assign(f.options, runnerTracing(settings, lifetime, start)(KEY, [ACCOUNT]));
      const host = await f.open();
      for (let generation = 2; generation <= 66; generation++) {
        f.receipt.generation = generation;
        const { fence } = await host.ready();
        await host.calls["session.teardown.v1"]({ ...teardown, fence });
      }
      f.receipt.generation = 1;
      await host.ready();
      const result = await host.run(execution);
      expect(await host.run(execution)).toStrictEqual(result);
      if (f.inputs.length !== 1) expect.unreachable();
      await host.end();
    }
    const bytes = requests.join("");
    expect(scans.join("")).toContain("session.turn");
    expect(bytes.match(/session\.turn/g)?.length, bytes).toBe(1);
    for (const value of ["runner", "build-1", "p-1", "run-1", "attempt-1", "invoke_agent", "anthropic", f.launch.model])
      if (!bytes.includes(value)) expect.unreachable(value);
    for (const value of [ACCOUNT, KEY, raw, text.objective, f.state.token, "gen_ai.tool.name"])
      if (!(value && !bytes.includes(value))) expect.unreachable();
  }, 30_000);

  // A missing scanner or a failed telemetry startup must never fall back to unchecked export.
  it("a failed scanner or trace startup loses only the observation", async () => {
    const { requests, settings, start } = collector();
    if (!settings.traces) expect.unreachable();
    for (const broken of [
      { ...settings, scanner: "/missing-scanner" },
      { ...settings, traces: { ...settings.traces, build: "bad build" } },
    ]) {
      await using lifetime = new AsyncDisposableStack();
      const f = fixtureHost(undefined, undefined, undefined, testCleanups);
      const { tracing } = runnerTracing(broken, lifetime, start)(KEY, [ACCOUNT]);
      if (!tracing) expect.unreachable();
      f.options.tracing = tracing;
      const host = await f.open();
      await host.ready();
      if ((await host.run(execution)).variant !== "completed") expect.unreachable();
      if (f.inputs.length !== 1) expect.unreachable();
    }
    expect(requests).toStrictEqual([]);
  });

  // A syntactically valid identity can still contain a protected value. Release immediately after ending the span.
  it("redaction precedes release and an unrecognized Codex model never leaves the runner", async () => {
    const { requests, settings, start } = collector();
    const account = Buffer.from(ACCOUNT.toUpperCase()).toString("hex");
    const attempt = "protected-attempt";
    {
      await using lifetime = new AsyncDisposableStack();
      const { tracing } = runnerTracing(settings, lifetime, start)(KEY, [ACCOUNT]);
      if (!tracing) expect.unreachable();
      const release = tracing.protect(attempt);
      const fence = { runId: KEY, attemptId: account, generation: 1 };
      if (!validateFence(fence)) expect.unreachable();
      tracing.start({ ...execution, fence }, "codex", "PrivateCustomerName")(true);
      const next = { ...fence, attemptId: attempt };
      if (!validateFence(next)) expect.unreachable();
      tracing.start({ ...execution, fence: next }, "codex", "gpt-6-luna")(false);
      release();
      tracing.start(execution, "agy", "gemini-4-neon-high")(false);
    }
    const bytes = requests.join("");
    expect(bytes.match(/session\.turn/g)?.length, bytes).toBe(3);
    for (const value of [
      "unknown",
      "openai",
      "gpt-6-luna",
      "google.gemini",
      "gemini-4-neon-high",
      "[REDACTED:TELEMETRY]",
    ])
      if (!bytes.includes(value)) expect.unreachable();
    for (const value of [KEY, account, attempt, "PrivateCustomerName", "anthropic"])
      if (bytes.includes(value)) expect.unreachable();
  });

  // A registration fault in one project says nothing about a turn still running in another.
  it("a trace worker failure exports only turns that have already ended", async () => {
    const { requests, settings, start } = collector();
    {
      await using lifetime = new AsyncDisposableStack();
      const { tracing } = runnerTracing(settings, lifetime, start)(KEY, [ACCOUNT]);
      if (!tracing) expect.unreachable();
      tracing.start(execution, "claude", "opus")(false);
      const logicalTurn = { ...execution.logicalTurn, projectId: "still-running" };
      if (!validateLogicalTurn(logicalTurn)) expect.unreachable();
      tracing.start({ ...execution, logicalTurn }, "claude", "sonnet");
      tracing.protect("short");
    }
    const bytes = requests.join("");
    expect(bytes).toMatch(/opus/);
    expect(bytes).not.toMatch(/still-running/);
  });

  // The scanner keeps a copy of its program of about 20 MiB. Each lost worker would leave one behind.
  it("a trace worker that falls behind exports what has ended and leaves no files", async () => {
    const { requests, settings, start, opened, messages } = collector();
    const folder = temporary();
    {
      await using lifetime = new AsyncDisposableStack();
      const { tracing } = runnerTracing(settings, lifetime, start)(KEY, [ACCOUNT]);
      if (!tracing) expect.unreachable();
      tracing.start(execution, "claude", "opus")(false);
      expect(existsSync(await opened)).toBe(true);
      const logicalTurn = { ...execution.logicalTurn, projectId: "still-running" };
      if (!validateLogicalTurn(logicalTurn)) expect.unreachable();
      tracing.start({ ...execution, logicalTurn }, "claude", "sonnet");
      // No answer of the worker can arrive before this loop ends.
      for (let index = 0; index < 600; index++) tracing.protect(`protected-value-${index}`)();
    }
    const bytes = requests.join("");
    expect(bytes).toMatch(/opus/);
    expect(bytes).not.toMatch(/still-running/);
    expect(messages.at(-1)).toStrictEqual({ kind: "lost" });
    expect(readdirSync(folder)).toStrictEqual([]);
  });

  it("a trace worker that can't close in time is ended and leaves no files", async () => {
    const { settings, start, opened, exported, terminated } = collector({ stallOnClose: true });
    const folder = temporary();
    const lifetime = new AsyncDisposableStack();
    const { tracing } = runnerTracing(settings, lifetime, start)(KEY, [ACCOUNT]);
    if (!tracing) expect.unreachable();
    tracing.start(execution, "claude", "opus")(false);
    const executable = await opened;
    jest.useFakeTimers();
    const closed = lifetime.disposeAsync();
    await exported;
    expect(existsSync(executable)).toBe(true);
    jest.advanceTimersByTime(9_999);
    expect(terminated).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await closed;
    expect(terminated).toHaveBeenCalledTimes(1);
    expect(readdirSync(folder)).toStrictEqual([]);
  });

  // A silent exporter or a dropped turn must never count as a clean trace.
  it("Jaeger receives each runner turn with its project and run and no private content", async () => {
    gitPrograms();
    const build = "runner-live";
    const store = traceStore();
    const spans: { traceId: string; spanId: string }[] = [];
    const { settings, start } = collector({
      build,
      onExport(batch) {
        spans.push(...batch.map((span) => span.spanContext()));
        store.receive(batch);
      },
    });
    const canaries = await turns(settings, start);
    expect(spans).toHaveLength(2);
    expect(new Set(spans.map((span) => span.traceId)).size).toBe(2);

    const stored = spans.map(({ traceId, spanId }, index) => {
      expect(traceId).toMatch(/^[0-9a-f]{32}$/);
      const records = store.lookup(traceId);
      expect(records).toHaveLength(1);
      const [record] = records;
      if (!record) expect.unreachable();
      expect(record).toMatchObject({ traceID: traceId, spanID: spanId, operationName: "session.turn" });
      const tags = Object.fromEntries(record.tags.map(({ key, value }) => [key, value]));
      expect(tags).toMatchObject({
        "factory.project_id": execution.logicalTurn.projectId,
        "factory.run_id": execution.fence.runId,
        "factory.attempt_id": execution.fence.attemptId,
        "factory.attempt_generation": execution.fence.generation,
        "factory.logical_turn_seq": index + 1,
        "factory.serving_build": build,
        "gen_ai.request.model": "unknown",
      });
      return Buffer.from(JSON.stringify(records));
    });

    for (const bytes of [...store.bodies, ...stored]) {
      const findings = scanExact(bytes, canaries);
      if (!findings.ok) expect.unreachable();
      expect(findings.value).toStrictEqual([]);
    }
  });
});
