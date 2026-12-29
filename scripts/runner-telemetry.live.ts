// Run with the private Jaeger and trace gate in packages/platform-db/tests/postgres.sh storage.
import { expect, onTestFinished, test } from "bun:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { parseHostSettings, parseRunnerConfig } from "../apps/runner/src/bindings/runner.ts";
import { runnerTracing } from "../apps/runner/src/bindings/tracing.ts";
import { KEY, machine } from "../apps/runner/tests/machine.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import { callTool, execution, fixtureHost, raw, text, turn } from "../packages/features/session/tests/host-fixture.ts";
import { scanExact } from "../packages/platform/scan/src/index.ts";

const build = "runner-live";

function local(port: string | undefined) {
  if (!(port && /^[1-9]\d{0,4}$/.test(port))) expect.unreachable("expected a published Jaeger port");
  return `http://127.0.0.1:${port}`;
}

// Keep the entire export, including fields Jaeger might discard. Forward the same bytes through admission.
async function capture(gate: string) {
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
  onTestFinished(() => server.close());
  await once(server, "listening");
  const address = server.address();
  if (!(address && typeof address !== "string")) expect.unreachable();
  return { bodies, url: `http://127.0.0.1:${address.port}/v1/traces` };
}

async function turns(url: string, lifetime: AsyncDisposableStack) {
  // machine fetches and verifies the pinned scanner.
  const { env } = machine();
  const configured = { ...env, FACTORY_WORKFLOW_BUILD: build, FACTORY_OTLP_TRACES_URL: url };
  parseRunnerConfig(configured);
  const f = fixtureHost();
  const trace = runnerTracing(parseHostSettings(configured), lifetime);
  Object.assign(f.options, trace(KEY, f.options.accountEmails));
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
    if (response.status !== 404) expect.unreachable();
    await sleep(200, undefined, { signal });
  }
}

// A silent exporter or a dropped turn must never count as a clean trace.
test("Jaeger receives each runner turn with its project and run and no private content", async () => {
  const { OTLP_HTTP_PORT, JAEGER_UI_PORT } = process.env;
  const { url, bodies } = await capture(local(OTLP_HTTP_PORT));
  let canaries: string[];
  {
    await using lifetime = new AsyncDisposableStack();
    canaries = await turns(url, lifetime);
    // Give the worker time to start under load before the runner's short shutdown deadline.
    for (const until = Date.now() + 10_000; exported(bodies).length < 2 && Date.now() < until; ) await sleep(50);
  }
  const spans = exported(bodies);
  if (spans.length !== 2) expect.unreachable();
  if (new Set(spans.map((span) => span.traceId)).size !== 2) expect.unreachable();
  const stored = await Promise.all(
    spans.map(async ({ traceId, spanId }, index) => {
      expect(traceId).toMatch(/^[0-9a-f]{32}$/);
      const body = await lookup(local(JAEGER_UI_PORT), traceId);
      const trace: Trace = JSON.parse(body);
      const records = trace.data.flatMap((entry) => entry.spans);
      if (records.length !== 1) expect.unreachable();
      const [record] = records;
      if (!(record && record.traceID === traceId && record.spanID === spanId)) expect.unreachable();
      if (record.operationName !== "session.turn") expect.unreachable();
      const tags = Object.fromEntries(record.tags.map(({ key, value }) => [key, value]));
      expect(tags["factory.project_id"]).toBe(execution.logicalTurn.projectId);
      expect(tags["factory.run_id"]).toBe(execution.fence.runId);
      expect(tags["factory.attempt_id"]).toBe(execution.fence.attemptId);
      expect(tags["factory.attempt_generation"]).toBe(execution.fence.generation);
      expect(tags["factory.logical_turn_seq"]).toBe(index + 1);
      if (tags["factory.serving_build"] !== build) expect.unreachable();
      return Buffer.from(body);
    }),
  );

  for (const bytes of [...bodies, ...stored]) {
    const findings = scanExact(bytes, canaries);
    if (!findings.ok) expect.unreachable();
    expect(findings.value).toStrictEqual([]);
  }
});
