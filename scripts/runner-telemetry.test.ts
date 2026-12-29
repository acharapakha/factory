import { afterEach, expect, jest, onTestFinished, test } from "bun:test";
import { once } from "node:events";
import { globSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env as environment } from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { runnerTracing } from "../apps/runner/src/bindings/tracing.ts";
import { ACCOUNT, KEY, machine } from "../apps/runner/tests/machine.ts";
import { validateFence, validateLogicalTurn } from "../packages/contracts/src/index.ts";
import { execution, fixtureHost, raw, teardown, text } from "../packages/features/session/tests/host-fixture.ts";

afterEach(() => {
  jest.useRealTimers();
});

async function collector(answers = true) {
  const requests: string[] = [];
  const server = createServer(async (request, response) => {
    const bytes: Buffer[] = [];
    for await (const chunk of request) bytes.push(chunk);
    requests.push(Buffer.concat(bytes).toString());
    if (answers) response.writeHead(200, { "content-type": "application/json" }).end("{}");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/traces`;
  const { env } = machine();
  const configured = { ...env, FACTORY_WORKFLOW_BUILD: "build-1", FACTORY_OTLP_TRACES_URL: url };
  parseRunnerConfig(configured);
  return { requests, settings: parseHostSettings(configured) };
}

// Even attempts that never get a turn must give back their exact matches. Replay must not start another span.
test("runner shutdown exports one checked turn after more attempts than the redaction limit", async () => {
  const { requests, settings } = await collector();
  const f = fixtureHost();
  {
    await using lifetime = new AsyncDisposableStack();
    Object.assign(f.options, runnerTracing(settings, lifetime)(KEY, [ACCOUNT]));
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
  expect(bytes.match(/session\.turn/g)?.length, bytes).toBe(1);
  for (const value of ["runner", "build-1", "p-1", "run-1", "attempt-1", "invoke_agent", "anthropic", f.launch.model])
    if (!bytes.includes(value)) expect.unreachable(value);
  for (const value of [ACCOUNT, KEY, raw, text.objective, f.state.token, "gen_ai.tool.name"])
    if (!(value && !bytes.includes(value))) expect.unreachable();
});

// A missing scanner or a failed telemetry startup must never fall back to unchecked export.
test("a failed scanner or trace startup loses only the observation", async () => {
  const { requests, settings } = await collector();
  if (!settings.traces) expect.unreachable();
  for (const broken of [
    { ...settings, scanner: "/missing-scanner" },
    { ...settings, traces: { ...settings.traces, build: "bad build" } },
  ]) {
    await using lifetime = new AsyncDisposableStack();
    const f = fixtureHost();
    const { tracing } = runnerTracing(broken, lifetime)(KEY, [ACCOUNT]);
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
test("redaction precedes release and an unrecognized Codex model never leaves the runner", async () => {
  const { requests, settings } = await collector();
  const account = Buffer.from(ACCOUNT.toUpperCase()).toString("hex");
  const attempt = "protected-attempt";
  {
    await using lifetime = new AsyncDisposableStack();
    const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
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
test("a trace worker failure exports only turns that have already ended", async () => {
  const { requests, settings } = await collector();
  {
    await using lifetime = new AsyncDisposableStack();
    const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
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

/** Everything that the runner and its trace worker leave in the temporary folder. */
function temporary() {
  const before = environment.TMPDIR;
  const folder = mkdtempSync(join(tmpdir(), "telemetry-test-"));
  environment.TMPDIR = folder;
  onTestFinished(() => {
    if (before === undefined) delete environment.TMPDIR;
    else environment.TMPDIR = before;
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

// The scanner keeps a copy of its program of about 20 MiB. Each lost worker would leave one behind.
test("a trace worker that falls behind exports what has ended and leaves no files", async () => {
  const { requests, settings } = await collector();
  const folder = temporary();
  {
    await using lifetime = new AsyncDisposableStack();
    const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
    if (!tracing) expect.unreachable();
    tracing.start(execution, "claude", "opus")(false);
    while (!globSync(`${folder}/**/gitleaks`).length) await delay(10);
    const logicalTurn = { ...execution.logicalTurn, projectId: "still-running" };
    if (!validateLogicalTurn(logicalTurn)) expect.unreachable();
    tracing.start({ ...execution, logicalTurn }, "claude", "sonnet");
    // No answer of the worker can arrive before this loop ends.
    for (let index = 0; index < 600; index++) tracing.protect(`protected-value-${index}`)();
  }
  const bytes = requests.join("");
  expect(bytes).toMatch(/opus/);
  expect(bytes).not.toMatch(/still-running/);
  expect(readdirSync(folder)).toStrictEqual([]);
});

test("a trace worker that can't close in time is ended and leaves no files", async () => {
  const { requests, settings } = await collector(false);
  const folder = temporary();
  const lifetime = new AsyncDisposableStack();
  const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
  if (!tracing) expect.unreachable();
  tracing.start(execution, "claude", "opus")(false);
  jest.useFakeTimers();
  const closed = lifetime.disposeAsync();
  while (!requests.length) await new Promise(setImmediate);
  if (!globSync(`${folder}/**/gitleaks`).length) expect.unreachable();
  jest.advanceTimersByTime(10_000);
  await closed;
  expect(readdirSync(folder)).toStrictEqual([]);
});
