import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import {
  validateAssignmentId,
  validateAttemptId,
  validateCommandId,
  validateDigest,
  validateItemId,
  validateRunId,
  validateTurnSeq,
} from "@acharapakha/factory-contracts";
import {
  initTelemetry,
  injectTraceContext,
  log,
  metric,
  withGenAiSpan,
  withSpan,
} from "@acharapakha/factory-platform/otel";
import { logs, SpanStatusCode, trace } from "@opentelemetry/api";
import { DataPointType } from "@opentelemetry/sdk-metrics";
import { collect } from "./support/collector.ts";
import { checked, cleanScanner, PROJECT, start } from "./support/telemetry.ts";

const project = { projectId: PROJECT };
const build = "build-1.2.3";
const resource = {
  "service.name": "worker",
  "service.version": build,
  "deployment.environment.name": "local",
  "factory.serving_build": build,
};
const identity = { "factory.project_id": PROJECT, "factory.serving_build": build };

describe("signals", () => {
  afterEach(() => {
    mock.restore();
  });

  // Every identity must survive the mapping, especially numeric zeroes and false flags.
  describe("", () => {
    let c: ReturnType<typeof collect>;
    let h: ReturnType<typeof start>;
    beforeEach(() => {
      c = collect();
      h = start();
    });
    afterEach(() => h?.shutdown());

    it("GenAI usage and factory identities on a child span and correlated log", async () => {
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
      if (!(child && parent)) expect.unreachable();
      expect(child.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
      if (parent.attributes["factory.evidence_outcome"] !== "committed") expect.unreachable();
      if (child.name !== "session.turn") expect.unreachable();
      expect(result).toStrictEqual({
        traceparent: `00-${child.spanContext().traceId}-${child.spanContext().spanId}-01`,
      });
      expect(child.resource.attributes).toStrictEqual(resource);
      expect(child.attributes).toStrictEqual({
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
      expect(c.logs[0]?.spanContext?.spanId).toBe(child.spanContext().spanId);
      expect(c.logs[0]?.attributes).toStrictEqual({ ...identity, "error.type": "access_denied" });
      expect(c.logs[0]?.resource.attributes).toStrictEqual(resource);
    });
  });

  describe("", () => {
    let c: ReturnType<typeof collect>;
    let h: ReturnType<typeof start>;
    beforeEach(() => {
      c = collect();
      h = start({ traceProviderNames: ["example.ai"] });
    });
    afterEach(() => h?.shutdown());

    it("spans export only the configured public provider names", async () => {
      for (const providerName of ["example.ai", "private-provider", undefined])
        await withGenAiSpan(
          "session.turn",
          { ...project, operationName: "invoke_agent", ...(providerName && { providerName }), requestModel: "unknown" },
          async () => {},
        );
      await h.shutdown();
      expect(c.spans.map((span) => span.attributes["gen_ai.provider.name"])).toStrictEqual([
        "example.ai",
        undefined,
        undefined,
      ]);
    });
  });

  // Third-party SDK users can bypass every wrapper and add prose outside attributes.
  it("rebuilds third-party spans and logs from allowed fields only", async () => {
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
    if (span?.name !== "sanitized.unknown_span") expect.unreachable();
    if (other?.name !== "RunActivity:jobs.task") expect.unreachable();
    if (other.attributes["factory.project_id"] !== "machine") expect.unreachable();
    const clean = {
      ...identity,
      "factory.run_id": "run",
      "temporal.run_id": "run",
      "temporal.workflow_id": "flow",
      "temporal.activity_id": "task",
    };
    expect(span.attributes).toStrictEqual(clean);
    expect(span.events).toStrictEqual([]);
    expect(span.status).toStrictEqual({ code: SpanStatusCode.ERROR });
    if (c.logs[0]?.body !== "telemetry.prevented") expect.unreachable();
    expect(c.logs[0]?.attributes).toStrictEqual(clean);
    expect(JSON.stringify([span, c.logs, c.metrics])).not.toMatch(/private|unapproved|native|forged/);
    if (!c.points().some((p) => p.name === "factory.telemetry.prevented" && p.attributes.reason === "event"))
      expect.unreachable();
  });

  // Exceptions must reach the caller without leaking a stack or causing retries.
  it("ends the failed span and rethrows the original business error", async () => {
    const c = collect();
    const h = start();
    const error = new Error("private words");
    await expect(
      withSpan("api.http.request", project, async (s) => {
        s.setErrorCode("invalid_request");
        throw error;
      }),
    ).rejects.toThrow(expect.toSatisfy((e) => e === error));
    await h.shutdown();
    if (c.spans[0]?.attributes["error.type"] !== "invalid_request") expect.unreachable();
    expect(c.spans[0]?.status).toStrictEqual({ code: SpanStatusCode.ERROR });
    expect(JSON.stringify(c.spans)).not.toMatch(/private/);
  });

  // Every instrument has a fixed label set, including machine-scoped gauges.
  it("exports every named instrument with project and build and no execution IDs", async () => {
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
    if (new Set(points.map((p) => p.name)).size !== 14) expect.unreachable();
    for (const point of points) {
      expect(point.resource).toStrictEqual(resource);
      expect(point.attributes["factory.project_id"]).toBe(
        point.name === "factory.quota.freshness" ? "machine" : PROJECT,
      );
      expect(JSON.stringify(point)).not.toMatch(/extra/);
    }
    if (
      points.find((p) => p.name === "gen_ai.client.operation.duration")?.attributes["gen_ai.provider.name"] !==
      "google.gemini"
    )
      expect.unreachable();
    expect(points.find((p) => p.name === "factory.quota.freshness")?.kind).toBe(DataPointType.GAUGE);
    expect(points.find((p) => p.name === "factory.journal.depth")?.value).toBe(-1);
    expect(points.find((p) => p.name === "gen_ai.client.token.usage")?.attributes).toStrictEqual({
      "factory.project_id": PROJECT,
      "gen_ai.provider.name": "local",
      "gen_ai.request.model": "model",
      "gen_ai.token.type": "output",
    });
  });

  // JavaScript callers must not add metrics, forge labels or poison aggregates.
  it("drops unknown metrics, invalid labels and nonfinite values", async () => {
    const c = collect();
    const h = start();
    // @ts-expect-error metric names are closed
    metric("private", 1, project);
    metric("factory.journal.depth", Number.NaN, project);
    metric("factory.labels.items", 1, { ...project, class: "U", cause: "private words" });
    await h.shutdown();
    expect(c.points().map((p) => [p.name, p.value])).toStrictEqual([["factory.telemetry.dropped", 3]]);
  });

  // A local install has no collector for metrics or logs.
  it("local defaults export traces and only sanitized JSON on stdout", async () => {
    const c = collect();
    const lines: string[] = [];
    spyOn(console, "log").mockImplementation((line: string) => lines.push(line));
    const h = initTelemetry({
      serviceName: "worker",
      deploymentEnv: "local",
      servingBuild: build,
      captureContent: false,
      scanner: cleanScanner,
    });
    if (!h.ok) expect.unreachable();
    await withSpan("container.op", project, async () => {});
    metric("factory.journal.depth", 1, project);
    // @ts-expect-error runtime input can bypass the event code type
    log("info", "private words", project);
    await h.value.shutdown();
    if (c.spans.length !== 1) expect.unreachable();
    if (c.metrics.length + c.logs.length !== 0) expect.unreachable();
    if (lines.length !== 1) expect.unreachable();
    if (JSON.parse(lines[0] ?? "{}").body !== "telemetry.prevented") expect.unreachable();
    expect(lines.join("")).not.toMatch(/private/);
  });

  // A third-party span can expose its provider's resource to code that adds metadata.
  it("a mutated SDK resource cannot change the export resource", async () => {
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
    expect(c.spans[0]?.resource.attributes).toStrictEqual(resource);
  });
});
