// Run with the private Jaeger and trace gate in packages/platform-db/tests/postgres.sh storage.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { runnerTracing } from "../apps/runner/src/bindings/tracing.ts";
import { KEY, machine } from "../apps/runner/tests/machine.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import { callTool, execution, fixtureHost, raw, text, turn } from "../packages/features/session/tests/host-fixture.ts";
import { scanExact } from "../packages/platform/scan/src/index.ts";

const build = "runner-live";

function local(port: string | undefined) {
  assert.ok(port && /^[1-9]\d{0,4}$/.test(port), "expected a published Jaeger port");
  return `http://127.0.0.1:${port}`;
}

// Keep the entire export, including fields Jaeger might discard. Forward the same bytes through admission.
async function capture(t: TestContext, gate: string) {
  const bodies: Buffer[] = [];
  const server = createServer(async (request, response) => {
    const body = await buffer(request);
    bodies.push(body);
    const upstream = await fetch(`${gate}/v1/traces`, {
      method: "POST",
      headers: { "content-type": request.headers["content-type"] ?? "" },
      body,
      signal: AbortSignal.timeout(3000),
    }).catch(() => undefined);
    if (!upstream) return response.writeHead(502).end();
    response.writeHead(upstream.status, { "content-type": "application/json" }).end(await upstream.text());
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return { bodies, url: `http://127.0.0.1:${address.port}/v1/traces` };
}

async function turns(t: TestContext, url: string, lifetime: AsyncDisposableStack) {
  // machine fetches and verifies the pinned scanner.
  const { env } = machine(t);
  const configured = { ...env, FACTORY_WORKFLOW_BUILD: build, FACTORY_OTLP_TRACES_URL: url };
  parseRunnerConfig(configured);
  const f = fixtureHost(t);
  const trace = runnerTracing(parseHostSettings(configured), lifetime);
  Object.assign(f.options, trace(KEY, f.options.accountEmails));
  // An unrecognized model could itself be encoded content in an otherwise allowed attribute.
  const profile = f.options.profiles.profile;
  assert.ok(profile);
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
      assert.ok((await callTool(f, command)).includes(file));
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
    assert.equal((await host.run(request)).variant, "completed");
    await assert.rejects(host.run({ ...request, logicalTurn: turn(2) }), { type: "turn_lost" });
  } finally {
    await host.end();
  }
  const proxy = f.sandboxes[0]?.env?.HTTPS_PROXY;
  assert.ok(proxy && f.state.token);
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

function exported(bodies: Buffer[]) {
  type Scope = { spans: { traceId: string; spanId: string }[] };
  return bodies.flatMap((body) => {
    const batch: { resourceSpans: { scopeSpans: Scope[] }[] } = JSON.parse(body.toString());
    return batch.resourceSpans.flatMap((resource) => resource.scopeSpans.flatMap((scope) => scope.spans));
  });
}

interface Trace {
  data: {
    spans: { traceID: string; spanID: string; operationName: string; tags: { key: string; value: unknown }[] }[];
  }[];
}

async function lookup(jaeger: string, traceId: string) {
  const signal = AbortSignal.timeout(10_000);
  for (;;) {
    const response = await fetch(`${jaeger}/api/traces/${traceId}`, { signal });
    const body = await response.text();
    if (response.ok) return body;
    assert.equal(response.status, 404);
    await sleep(200, undefined, { signal });
  }
}

// A silent exporter or a dropped turn must never count as a clean trace.
test("Jaeger receives each runner turn with its project and run and no private content", async (t) => {
  const { OTLP_HTTP_PORT, JAEGER_UI_PORT } = process.env;
  const { url, bodies } = await capture(t, local(OTLP_HTTP_PORT));
  let canaries: string[];
  {
    await using lifetime = new AsyncDisposableStack();
    canaries = await turns(t, url, lifetime);
    // Give the worker time to start under load before the runner's short shutdown deadline.
    for (const until = Date.now() + 10_000; exported(bodies).length < 2 && Date.now() < until; ) await sleep(50);
  }
  const spans = exported(bodies);
  assert.equal(spans.length, 2);
  assert.equal(new Set(spans.map((span) => span.traceId)).size, 2);
  const stored = await Promise.all(
    spans.map(async ({ traceId, spanId }, index) => {
      assert.match(traceId, /^[0-9a-f]{32}$/);
      const body = await lookup(local(JAEGER_UI_PORT), traceId);
      const trace: Trace = JSON.parse(body);
      const records = trace.data.flatMap((entry) => entry.spans);
      assert.equal(records.length, 1);
      const [record] = records;
      assert.ok(record && record.traceID === traceId && record.spanID === spanId);
      assert.equal(record.operationName, "session.turn");
      const tags = Object.fromEntries(record.tags.map(({ key, value }) => [key, value]));
      assert.equal(tags["factory.project_id"], execution.logicalTurn.projectId);
      assert.equal(tags["factory.run_id"], execution.fence.runId);
      assert.equal(tags["factory.attempt_id"], execution.fence.attemptId);
      assert.equal(tags["factory.attempt_generation"], execution.fence.generation);
      assert.equal(tags["factory.logical_turn_seq"], index + 1);
      assert.equal(tags["factory.serving_build"], build);
      return Buffer.from(body);
    }),
  );

  for (const bytes of [...bodies, ...stored]) {
    const findings = scanExact(bytes, canaries);
    assert.ok(findings.ok);
    assert.deepEqual(findings.value, []);
  }
});
