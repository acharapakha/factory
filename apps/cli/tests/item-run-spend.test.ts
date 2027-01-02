import { afterEach, describe, expect, it } from "bun:test";
import { api, cli, closeCliFixtures } from "./cli-fixture.ts";

const writer = {
  runId: "writer",
  tryNumber: 1,
  startedAt: "2026-01-01T10:00:00.000Z",
  endedAt: "2026-01-01T10:01:00.000Z",
  part: "wrote",
  purpose: "first version",
  program: "example",
  model: "small",
  state: "completed",
  reason: null,
  result: "change ready",
  conversation: "round_resumed",
  newInputTokens: "500",
  cachedInputTokens: "300",
  outputTokens: "200",
  pricedUsd: "0.01",
  atMost: false,
  countsComplete: true,
  unpriced: false,
};

const report = {
  projectId: "proj-1",
  itemId: "item-1",
  priceListDate: "2026-01-01",
  starts: 2,
  total: {
    tokens: "1000",
    pricedUsd: "0.01",
    atMost: false,
    reports: 1,
    unpricedAttempts: 0,
    receiptDatedReports: 0,
    pendingAttempts: 0,
    missingAttempts: 1,
    legacyTurnsWithoutReports: 0,
  },
  runs: [
    writer,
    {
      ...writer,
      runId: "review",
      startedAt: "2026-01-01T10:02:00.000Z",
      endedAt: "2026-01-01T10:02:15.000Z",
      part: "reviewed",
      purpose: "first review",
      result: "objected",
      conversation: "refused",
      newInputTokens: null,
      cachedInputTokens: null,
      outputTokens: null,
      pricedUsd: null,
      countsComplete: false,
    },
    {
      ...writer,
      runId: "review-replaced",
      startedAt: "2026-01-01T10:03:00.000Z",
      endedAt: "2026-01-01T10:03:15.000Z",
      part: "reviewed",
      purpose: "second review",
      program: "other-provider",
      result: "passed",
      conversation: "program_changed",
      newInputTokens: "0",
      cachedInputTokens: "0",
      outputTokens: "0",
      pricedUsd: "0.00",
    },
    {
      ...writer,
      runId: "restart",
      tryNumber: 2,
      startedAt: "2026-01-01T10:05:00.000Z",
      endedAt: "2026-01-01T10:05:03.000Z",
      purpose: "after a restart",
      state: "failed",
      reason: "provision_failed",
      result: "never started",
      conversation: null,
      newInputTokens: "0",
      cachedInputTokens: "0",
      outputTokens: "0",
      pricedUsd: "0.00",
    },
  ],
};

describe("spend an item", () => {
  afterEach(closeCliFixtures);

  it("shows a run table and uses the server subtotal without a new capability or option", async () => {
    const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
    const { projectId, itemId } = report;
    const project = `/v1/projects/${projectId}`;
    const pages: Record<string, unknown> = {
      "/versions": versions,
      "/v1/capabilities": { versions, authorizedChoices: [projectId], operations: [] },
      [`${project}/capabilities`]: { projectId, name: "one", versions, operations: ["GetProjectSpend"], channels: [] },
      [`${project}/work/${itemId}/run-history`]: report,
      [`${project}/work/${itemId}/run-spend`]: {
        ...report,
        runs: report.runs.map(({ conversation: _conversation, ...run }) => run),
      },
    };
    let historyAvailable = true;
    const baseUrl = api((request, response) => {
      if (!historyAvailable && request.url === `${project}/work/${itemId}/run-history`) {
        response.writeHead(404, { "content-type": "application/problem+json" }).end(
          JSON.stringify({
            type: "urn:factory:problem:access_denied",
            title: "Refused",
            status: 404,
            code: "access_denied",
            retryable: false,
            correlationId: "corr-1",
          }),
        );
        return;
      }
      const body = pages[request.url];
      if (!body) expect.unreachable(request.url);
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
    const env = { FACTORY_API_URL: baseUrl, FACTORY_TOKEN: "synthetic-owner" };
    const { status, stderr, stdout } = await cli(env, ["spend", itemId]);
    expect(status, stderr).toBe(0);
    expect(stdout).toContain("2 starts at list prices on 2026-01-01");
    expect(stdout).toMatch(
      /Try .*Start \(UTC\).*Duration .*Role .*Purpose .*Program .*Model .*Result .*New .*Cached .*Out .*USD/,
    );
    expect(stdout).toMatch(
      /^1 .*10:00:00 .*1m 0s .*wrote .*first version .*"small" .*change ready .*500 .*300 .*200 .*\$0\.01 .*same agent continued its conversation from the previous round$/m,
    );
    expect(stdout).toMatch(
      /^1 .*reviewed .*first review .*objected .*counts missing .*new agent took over because the program refused the previous conversation$/m,
    );
    expect(stdout).toMatch(
      /^1 .*reviewed .*second review .*other-provider .*passed .*new agent took over because another provider was chosen$/m,
    );
    expect(stdout).toMatch(/^2 .*3s .*after a restart .*never started .*0 .*0 .*0 .*\$0\.00 .*not recorded$/m);
    expect(stdout).toContain("Total: priced subtotal $0.01, 1,000 tokens, 1 missing report");
    expect(stdout).not.toContain("unpriced");
    const json = await cli(env, ["spend", itemId, "--json"]);
    expect(JSON.parse(json.stdout)).toEqual(report);
    historyAvailable = false;
    const legacy = await cli(env, ["spend", itemId, "--json"]);
    expect(legacy.status, legacy.stderr).toBe(0);
    expect(JSON.parse(legacy.stdout)).toEqual({
      ...report,
      runs: report.runs.map((run) => ({ ...run, conversation: null })),
    });
    expect((await cli(env, ["spend", itemId, "--month", "2026-01"])).status).toBe(2);
  });

  it("matches provider takeovers across unfocused and correctness reviews while keeping design and same-provider changes distinct", async () => {
    const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
    const { projectId, itemId } = report;
    const project = `/v1/projects/${projectId}`;
    const reviewRun = (runId: string, purpose: string, program: string, conversation: string, state = "completed") => ({
      ...writer,
      runId,
      part: "reviewed",
      purpose,
      program,
      state,
      result: state === "completed" ? "objected" : "cancelled",
      conversation,
    });
    const history = {
      ...report,
      runs: [
        reviewRun("r1", "first review", "claude", "started"),
        reviewRun("r2-correctness", "check correctness", "codex", "program_changed"),
        reviewRun("r2-design", "check design", "agy", "started"),
        reviewRun("r3-single", "second review", "agy", "program_changed"),
        reviewRun("r4-limited", "third review", "agy", "round_resumed", "cancelled"),
        reviewRun("r4-failover", "review 4", "claude", "program_changed"),
        reviewRun("r5-same-provider", "review 5", "claude", "program_changed"),
      ],
    };
    const pages: Record<string, unknown> = {
      "/versions": versions,
      "/v1/capabilities": { versions, authorizedChoices: [projectId], operations: [] },
      [`${project}/capabilities`]: { projectId, name: "one", versions, operations: ["GetProjectSpend"], channels: [] },
      [`${project}/work/${itemId}/run-history`]: history,
    };
    const baseUrl = api((request, response) => {
      const body = pages[request.url];
      if (!body) expect.unreachable(request.url);
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
    const { status, stderr, stdout } = await cli({ FACTORY_API_URL: baseUrl, FACTORY_TOKEN: "synthetic-owner" }, [
      "spend",
      itemId,
    ]);
    expect(status, stderr).toBe(0);
    expect(stdout).toMatch(
      /^1 .*reviewed .*check correctness .*codex .*new agent took over because another provider was chosen$/m,
    );
    expect(stdout).toMatch(
      /^1 .*reviewed .*second review .*agy .*new agent took over because another provider was chosen$/m,
    );
    expect(stdout).toMatch(
      /^1 .*reviewed .*review 4 .*claude .*new agent took over because another provider was chosen$/m,
    );
    expect(stdout).toMatch(
      /^1 .*reviewed .*review 5 .*claude .*new agent took over because the program or its settings changed$/m,
    );
  });
});
