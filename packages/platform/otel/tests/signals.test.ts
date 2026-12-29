import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import {
  validateAssignmentId,
  validateAttemptId,
  validateCommandId,
  validateDigest,
  validateItemId,
  validateRunId,
  validateTurnSeq,
} from "@acharapakha/factory-contracts";
import { logs, SpanStatusCode, trace } from "@opentelemetry/api";
import { DataPointType } from "@opentelemetry/sdk-metrics";
import { initTelemetry, injectTraceContext, log, metric, withGenAiSpan, withSpan } from "../src/index.ts";
import { collect } from "./support/collector.ts";
import { checked, cleanScanner, PROJECT, start } from "./support/telemetry.ts";

afterEach(() => mock.restoreAll());
const project = { projectId: PROJECT };
const build = "build-1.2.3";
const resource = {
  "service.name": "worker",
  "service.version": build,
  "deployment.environment.name": "local",
  "factory.serving_build": build,
};
const identity = { "factory.project_id": PROJECT, "factory.serving_build": build };

// Every identity must survive the mapping, especially numeric zeroes and false flags.
test("GenAI usage and factory identities on a child span and correlated log", async (t) => {
  const c = collect();
  const h = start();
  t.after(() => h.shutdown());
  const digest = checked(validateDigest, `sha256:${"a".repeat(64)}`);
  const attrs = {
    ...project,
    itemId: checked(validateItemId, "item"),
    stageTraversalId: "stage",
    assignmentId: checked(validateAssignmentId, "assignment"),
    runId: checked(validateRunId, "run"),
    attemptId: checked(validateAttemptId, "attempt"),
    attemptGeneration: 2,
    logicalTurnSeq: checked(validateTurnSeq, 0),
    operationKey: "op",
    stepId: "step",
    evidenceId: "evidence",
    requestId: "req",
    commandId: checked(validateCommandId, "cmd"),
    itemManifestId: "manifest",
    assemblyDigest: digest,
    labelU: true,
    labelS: false,
  };
  const result = await withSpan("session.provision", project, async (s) => {
    s.setOutcome("committed");
    return withGenAiSpan(
      "session.turn",
      {
        ...attrs,
        evidenceOutcome: "buffered",
        providerName: "anthropic",
        operationName: "invoke_agent",
        agentName: "lead",
        requestModel: "org/model:v2",
      },
      async (usage) => {
        await Promise.resolve();
        usage({
          inputTokens: 10,
          outputTokens: 0,
          cacheReadInputTokens: 4,
          cacheCreationInputTokens: 2,
          responseModel: "model-2",
          errorType: "access_denied",
        });
        log("warn", "session.turn_failed", { ...project, errorType: "access_denied" });
        return injectTraceContext();
      },
    );
  });
  await h.shutdown();
  const [child, parent] = c.spans;
  assert.ok(child && parent);
  assert.equal(child.parentSpanContext?.spanId, parent.spanContext().spanId);
  assert.equal(parent.attributes["factory.evidence_outcome"], "committed");
  assert.equal(child.name, "session.turn");
  assert.deepEqual(result, { traceparent: `00-${child.spanContext().traceId}-${child.spanContext().spanId}-01` });
  assert.deepEqual(child.resource.attributes, resource);
  assert.deepEqual(child.attributes, {
    ...identity,
    "factory.item_id": "item",
    "factory.stage_traversal_id": "stage",
    "factory.assignment_id": "assignment",
    "factory.run_id": "run",
    "factory.attempt_id": "attempt",
    "factory.attempt_generation": 2,
    "factory.logical_turn_seq": 0,
    "factory.operation_key": "op",
    "factory.step_id": "step",
    "factory.evidence_id": "evidence",
    "factory.evidence_outcome": "buffered",
    "factory.request_id": "req",
    "factory.command_id": "cmd",
    "factory.item_manifest_id": "manifest",
    "factory.assembly_digest": digest,
    "factory.label_u": true,
    "factory.label_s": false,
    "gen_ai.conversation.id": "run",
    "gen_ai.operation.name": "invoke_agent",
    "gen_ai.provider.name": "anthropic",
    "gen_ai.request.model": "org/model:v2",
    "gen_ai.agent.name": "lead",
    "gen_ai.response.model": "model-2",
    "gen_ai.usage.input_tokens": 10,
    "gen_ai.usage.output_tokens": 0,
    "gen_ai.usage.cache_read.input_tokens": 4,
    "gen_ai.usage.cache_creation.input_tokens": 2,
    "error.type": "access_denied",
  });
  assert.equal(c.logs[0]?.spanContext?.spanId, child.spanContext().spanId);
  assert.deepEqual(c.logs[0]?.attributes, { ...identity, "error.type": "access_denied" });
  assert.deepEqual(c.logs[0]?.resource.attributes, resource);
});

test("spans export only the configured public provider names", async (t) => {
  const c = collect();
  const h = start({ traceProviderNames: ["example.ai"] });
  t.after(() => h.shutdown());
  for (const providerName of ["example.ai", "private-provider", undefined])
    await withGenAiSpan(
      "session.turn",
      { ...project, operationName: "invoke_agent", ...(providerName && { providerName }), requestModel: "unknown" },
      async () => {},
    );
  await h.shutdown();
  assert.deepEqual(
    c.spans.map((span) => span.attributes["gen_ai.provider.name"]),
    ["example.ai", undefined, undefined],
  );
});

// Third-party SDK users can bypass every wrapper and add prose outside attributes.
test("rebuilds third-party spans and logs from allowed fields only", async () => {
  const c = collect();
  const h = start();
  const prose = "private words";
  const tracer = trace.getTracer(prose, "private");
  const attrs = {
    "factory.project_id": PROJECT,
    "factory.serving_build": "forged",
    "factory.run_id": "run",
    "gen_ai.conversation.id": "native",
    "gen_ai.request.model": prose,
    "gen_ai.usage.input_tokens": -1,
    "gen_ai.tool.name": "unapproved",
    "error.type": "unknown",
    "http.request.body": prose,
    "gen_ai.input.messages": prose,
    "temporal.run_id": "run",
    "temporal.workflow_id": "flow",
    "temporal.activity_id": "task",
  };
  const parent = tracer.startSpan("RunActivity:jobs.task");
  const s = tracer.startSpan(prose, {
    attributes: attrs,
    links: [{ context: parent.spanContext(), attributes: { message: prose } }],
  });
  s.addEvent(prose).recordException(new Error(prose));
  s.setStatus({ code: SpanStatusCode.ERROR, message: prose }).end();
  parent.end();
  logs.getLogger(prose).emit({ body: prose, eventName: prose, severityText: prose, attributes: attrs });
  await h.shutdown();
  const [span, other] = c.spans;
  assert.equal(span?.name, "sanitized.unknown_span");
  assert.equal(other?.name, "RunActivity:jobs.task");
  assert.equal(other.attributes["factory.project_id"], "machine");
  const clean = {
    ...identity,
    "factory.run_id": "run",
    "temporal.run_id": "run",
    "temporal.workflow_id": "flow",
    "temporal.activity_id": "task",
  };
  assert.deepEqual(span.attributes, clean);
  assert.deepEqual(span.events, []);
  assert.deepEqual(span.status, { code: SpanStatusCode.ERROR });
  assert.equal(c.logs[0]?.body, "telemetry.prevented");
  assert.deepEqual(c.logs[0]?.attributes, clean);
  assert.doesNotMatch(JSON.stringify([span, c.logs, c.metrics]), /private|unapproved|native|forged/);
  assert.ok(c.points().some((p) => p.name === "factory.telemetry.prevented" && p.attributes.reason === "event"));
});

// Exceptions must reach the caller without leaking a stack or causing retries.
test("ends the failed span and rethrows the original business error", async () => {
  const c = collect();
  const h = start();
  const error = new Error("private words");
  await assert.rejects(
    withSpan("api.http.request", project, async (s) => {
      s.setErrorCode("invalid_request");
      throw error;
    }),
    (e) => e === error,
  );
  await h.shutdown();
  assert.equal(c.spans[0]?.attributes["error.type"], "invalid_request");
  assert.deepEqual(c.spans[0]?.status, { code: SpanStatusCode.ERROR });
  assert.doesNotMatch(JSON.stringify(c.spans), /private/);
});

// Every instrument has a fixed label set, including machine-scoped gauges.
test("exports every named instrument with project and build and no execution IDs", async () => {
  const c = collect();
  const h = start();
  const p = { ...project, runId: "extra" };
  metric("gen_ai.client.token.usage", 2, { ...p, providerName: "local", requestModel: "model", tokenType: "output" });
  metric("gen_ai.client.operation.duration", 0.5, {
    ...p,
    providerName: "google.gemini",
    operationName: "chat",
    requestModel: "model",
  });
  metric("factory.telemetry.prevented", 1, { ...p, signal: "log", reason: "log_body" });
  metric("factory.telemetry.dropped", 1, { ...p, signal: "metric", reason: "scan_error_drop" });
  metric("factory.outbox.lag_seconds", 1, { ...p, kind: "wake" });
  metric("factory.outbox.dead", 1, { ...p, kind: "dispatch" });
  metric("factory.journal.depth", -1, p);
  metric("factory.evidence.outcomes", 1, { ...p, outcome: "conflict" });
  metric("factory.labels.items", 1, { ...p, class: "U_S", cause: "scan" });
  metric("factory.fence.rejections", 1, { ...p, site: "commit" });
  metric("factory.recovery.duration_seconds", 2, p);
  metric("factory.reconcile.divergences", 1, { ...p, check: "state" });
  metric("factory.quota.freshness", 3, { projectId: "machine", providerAccountRef: "account" });
  metric("factory.approvals.voided", 1, { ...p, cause: "expired" });
  await h.shutdown();
  const points = c.points();
  assert.equal(new Set(points.map((p) => p.name)).size, 14);
  for (const point of points) {
    assert.deepEqual(point.resource, resource);
    assert.equal(
      point.attributes["factory.project_id"],
      point.name === "factory.quota.freshness" ? "machine" : PROJECT,
    );
    assert.doesNotMatch(JSON.stringify(point), /extra/);
  }
  assert.equal(
    points.find((p) => p.name === "gen_ai.client.operation.duration")?.attributes["gen_ai.provider.name"],
    "google.gemini",
  );
  assert.equal(points.find((p) => p.name === "factory.quota.freshness")?.kind, DataPointType.GAUGE);
  assert.equal(points.find((p) => p.name === "factory.journal.depth")?.value, -1);
  assert.deepEqual(points.find((p) => p.name === "gen_ai.client.token.usage")?.attributes, {
    "factory.project_id": PROJECT,
    "gen_ai.provider.name": "local",
    "gen_ai.request.model": "model",
    "gen_ai.token.type": "output",
  });
});

// JavaScript callers must not add metrics, forge labels or poison aggregates.
test("drops unknown metrics, invalid labels and nonfinite values", async () => {
  const c = collect();
  const h = start();
  // @ts-expect-error metric names are closed
  metric("private", 1, project);
  metric("factory.journal.depth", Number.NaN, project);
  metric("factory.labels.items", 1, { ...project, class: "U", cause: "private words" });
  await h.shutdown();
  assert.deepEqual(
    c.points().map((p) => [p.name, p.value]),
    [["factory.telemetry.dropped", 3]],
  );
});

// A local install has no collector for metrics or logs.
test("local defaults export traces and only sanitized JSON on stdout", async () => {
  const c = collect();
  const lines: string[] = [];
  mock.method(console, "log", (line: string) => lines.push(line));
  const h = initTelemetry({
    serviceName: "worker",
    deploymentEnv: "local",
    servingBuild: build,
    captureContent: false,
    scanner: cleanScanner,
  });
  assert.ok(h.ok);
  await withSpan("container.op", project, async () => {});
  metric("factory.journal.depth", 1, project);
  // @ts-expect-error runtime input can bypass the event code type
  log("info", "private words", project);
  await h.value.shutdown();
  assert.equal(c.spans.length, 1);
  assert.equal(c.metrics.length + c.logs.length, 0);
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0] ?? "{}").body, "telemetry.prevented");
  assert.doesNotMatch(lines.join(""), /private/);
});

// A third-party span can expose its provider's resource to code that adds metadata.
test("a mutated SDK resource cannot change the export resource", async () => {
  const c = collect();
  const h = start();
  const span = trace.getTracer("third-party").startSpan("session.turn");
  if (
    "resource" in span &&
    span.resource &&
    typeof span.resource === "object" &&
    "attributes" in span.resource &&
    span.resource.attributes &&
    typeof span.resource.attributes === "object"
  ) {
    Reflect.set(span.resource.attributes, "host.name", "private words");
  }
  span.end();
  await h.shutdown();
  assert.deepEqual(c.spans[0]?.resource.attributes, resource);
});
