import assert from "node:assert/strict";
import { once } from "node:events";
import { globSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env as environment } from "node:process";
import { type TestContext, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { runnerTracing } from "../apps/runner/src/bindings/tracing.ts";
import { ACCOUNT, KEY, machine } from "../apps/runner/tests/machine.ts";
import { validateFence, validateLogicalTurn } from "../packages/contracts/src/index.ts";
import { execution, fixtureHost, raw, teardown, text } from "../packages/features/session/tests/host-fixture.ts";

async function collector(t: TestContext, answers = true) {
  const requests: string[] = [];
  const server = createServer(async (request, response) => {
    const bytes: Buffer[] = [];
    for await (const chunk of request) bytes.push(chunk);
    requests.push(Buffer.concat(bytes).toString());
    if (answers) response.writeHead(200, { "content-type": "application/json" }).end("{}");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/traces`;
  const { env } = machine(t);
  const configured = { ...env, FACTORY_WORKFLOW_BUILD: "build-1", FACTORY_OTLP_TRACES_URL: url };
  parseRunnerConfig(configured);
  return { requests, settings: parseHostSettings(configured) };
}

// Even attempts that never get a turn must give back their exact matches. Replay must not start another span.
test("runner shutdown exports one checked turn after more attempts than the redaction limit", async (t) => {
  const { requests, settings } = await collector(t);
  const f = fixtureHost(t);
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
    assert.deepEqual(await host.run(execution), result);
    assert.equal(f.inputs.length, 1);
    await host.end();
  }
  const bytes = requests.join("");
  assert.equal(bytes.match(/session\.turn/g)?.length, 1, bytes);
  for (const value of ["runner", "build-1", "p-1", "run-1", "attempt-1", "invoke_agent", "anthropic", f.launch.model])
    assert.ok(bytes.includes(value), value);
  for (const value of [ACCOUNT, KEY, raw, text.objective, f.state.token, "gen_ai.tool.name"])
    assert.ok(value && !bytes.includes(value));
});

// A missing scanner or a failed telemetry startup must never fall back to unchecked export.
test("a failed scanner or trace startup loses only the observation", async (t) => {
  const { requests, settings } = await collector(t);
  assert.ok(settings.traces);
  for (const broken of [
    { ...settings, scanner: "/missing-scanner" },
    { ...settings, traces: { ...settings.traces, build: "bad build" } },
  ]) {
    await using lifetime = new AsyncDisposableStack();
    const f = fixtureHost(t);
    const { tracing } = runnerTracing(broken, lifetime)(KEY, [ACCOUNT]);
    assert.ok(tracing);
    f.options.tracing = tracing;
    const host = await f.open();
    await host.ready();
    assert.equal((await host.run(execution)).variant, "completed");
    assert.equal(f.inputs.length, 1);
  }
  assert.deepEqual(requests, []);
});

// A syntactically valid identity can still contain a protected value. Release immediately after ending the span.
test("redaction precedes release and an unrecognized Codex model never leaves the runner", async (t) => {
  const { requests, settings } = await collector(t);
  const account = Buffer.from(ACCOUNT.toUpperCase()).toString("hex");
  const attempt = "protected-attempt";
  {
    await using lifetime = new AsyncDisposableStack();
    const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
    assert.ok(tracing);
    const release = tracing.protect(attempt);
    const fence = { runId: KEY, attemptId: account, generation: 1 };
    assert.ok(validateFence(fence));
    tracing.start({ ...execution, fence }, "codex", "PrivateCustomerName")(true);
    const next = { ...fence, attemptId: attempt };
    assert.ok(validateFence(next));
    tracing.start({ ...execution, fence: next }, "codex", "gpt-6-luna")(false);
    release();
    tracing.start(execution, "agy", "gemini-4-neon-high")(false);
  }
  const bytes = requests.join("");
  assert.equal(bytes.match(/session\.turn/g)?.length, 3, bytes);
  for (const value of [
    "unknown",
    "openai",
    "gpt-6-luna",
    "google.gemini",
    "gemini-4-neon-high",
    "[REDACTED:TELEMETRY]",
  ])
    assert.ok(bytes.includes(value));
  for (const value of [KEY, account, attempt, "PrivateCustomerName", "anthropic"]) assert.ok(!bytes.includes(value));
});

// A registration fault in one project says nothing about a turn still running in another.
test("a trace worker failure exports only turns that have already ended", async (t) => {
  const { requests, settings } = await collector(t);
  {
    await using lifetime = new AsyncDisposableStack();
    const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
    assert.ok(tracing);
    tracing.start(execution, "claude", "opus")(false);
    const logicalTurn = { ...execution.logicalTurn, projectId: "still-running" };
    assert.ok(validateLogicalTurn(logicalTurn));
    tracing.start({ ...execution, logicalTurn }, "claude", "sonnet");
    tracing.protect("short");
  }
  const bytes = requests.join("");
  assert.match(bytes, /opus/);
  assert.doesNotMatch(bytes, /still-running/);
});

/** Everything that the runner and its trace worker leave in the temporary folder. */
function temporary(t: TestContext) {
  const before = environment.TMPDIR;
  const folder = mkdtempSync(join(tmpdir(), "telemetry-test-"));
  environment.TMPDIR = folder;
  t.after(() => {
    if (before === undefined) delete environment.TMPDIR;
    else environment.TMPDIR = before;
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

// The scanner keeps a copy of its program of about 20 MiB. Each lost worker would leave one behind.
test("a trace worker that falls behind exports what has ended and leaves no files", async (t) => {
  const { requests, settings } = await collector(t);
  const folder = temporary(t);
  {
    await using lifetime = new AsyncDisposableStack();
    const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
    assert.ok(tracing);
    tracing.start(execution, "claude", "opus")(false);
    while (!globSync(`${folder}/**/gitleaks`).length) await delay(10);
    const logicalTurn = { ...execution.logicalTurn, projectId: "still-running" };
    assert.ok(validateLogicalTurn(logicalTurn));
    tracing.start({ ...execution, logicalTurn }, "claude", "sonnet");
    // No answer of the worker can arrive before this loop ends.
    for (let index = 0; index < 600; index++) tracing.protect(`protected-value-${index}`)();
  }
  const bytes = requests.join("");
  assert.match(bytes, /opus/);
  assert.doesNotMatch(bytes, /still-running/);
  assert.deepEqual(readdirSync(folder), []);
});

test("a trace worker that can't close in time is ended and leaves no files", async (t) => {
  const { requests, settings } = await collector(t, false);
  const folder = temporary(t);
  const lifetime = new AsyncDisposableStack();
  const { tracing } = runnerTracing(settings, lifetime)(KEY, [ACCOUNT]);
  assert.ok(tracing);
  tracing.start(execution, "claude", "opus")(false);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const closed = lifetime.disposeAsync();
  while (!requests.length) await new Promise(setImmediate);
  assert.ok(globSync(`${folder}/**/gitleaks`).length);
  t.mock.timers.tick(10_000);
  await closed;
  assert.deepEqual(readdirSync(folder), []);
});
