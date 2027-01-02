import { afterEach, describe, expect, it } from "bun:test";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import { memoryRepositories, openMemoryProject } from "@acharapakha/factory-platform-db/started-service-store";
import { chatReach } from "../src/bindings/chat-login.ts";
import { spendBindings } from "../src/bindings/spend.ts";
import { chatOf, principal } from "./fixtures/client-sessions.ts";
import { closeFixtures } from "./fixtures/folder.ts";
import { baseUrl, serveSdk } from "./fixtures/http.ts";

const item = "item-1";
const at = "2026-01-19T10:00:00.000Z";
const model = "claude-sonnet-5-6";

function run(run_id: string, part: string | null, selected = model) {
  return {
    item_id: item,
    run_id,
    part,
    changed: part === "wrote",
    objection: false,
    interrupt: null,
    task: null,
    program: part ? "claude" : null,
    model: part ? selected : null,
    state: part ? "completed" : "failed",
    reason: part ? null : "provision_failed",
    conversation: null,
    started_at: at,
    ended_at: part ? at : null,
  };
}

function attempt(run_id: string, generation: number, tokens: number | null, selected = model) {
  return {
    item_id: item,
    run_id,
    provider: "claude",
    model: selected,
    generation: String(generation),
    logical_turn_seq: "1",
    new_input_tokens: tokens === null ? null : String(tokens),
    cached_input_tokens: tokens === null ? null : "0",
    output_tokens: tokens === null ? null : "0",
    cache_write_tokens: tokens === null ? null : "0",
    received_at: null,
    decided_at: null,
    pending: false,
  };
}

function review(run_id: string, answer: "ask_owner" | "approve") {
  const headRevision = "a".repeat(40);
  const diffDigest = `sha256:${"b".repeat(64)}`;
  return {
    item_id: item,
    run_id,
    traversal_id: run_id,
    head_revision: headRevision,
    diff_digest: diffDigest,
    answer: {
      schemaVersion: 1,
      headRevision,
      diffDigest,
      answer,
      summary: "Review",
      reasons: answer === "approve" ? [] : [{ code: "unsure", text: "Check this", paths: [] }],
      lookedAt: [],
    },
  };
}

describe("item run spend", () => {
  afterEach(closeFixtures);

  it("groups attempts by run across starts and matches the ticket subtotal before rounding", async () => {
    const project = openMemoryProject();
    const { projectId } = project;
    const start = {
      item_id: item,
      identifier: "example",
      connector_id: "tracker",
      source_object_id: "ticket-1",
      try_number: 1,
      work_type: null,
      cap: null,
      thresholds: null,
      entry: null,
    };
    project.spendStarts.push(
      start,
      { ...start, item_id: "restart", try_number: 2 },
      { ...start, item_id: "elsewhere", connector_id: "other" },
      { ...start, item_id: "unlinked", try_number: null },
    );
    project.reviews.push(review("run-2", "ask_owner"), review("again", "approve"));
    project.spendRuns.push(
      run("run-1", "wrote"),
      run("run-2", "reviewed"),
      { ...run("repair", "wrote"), conversation: "round_resumed" },
      { ...run("again", "reviewed"), conversation: "refused" },
      run("run-3", "helped", "unknown-model"),
      { ...run("run-4", "planned"), task: "brief", state: "stopped", ended_at: null },
      run("run-5", null),
      run("adopted", "wrote"), // Finished journal, no attempts in this run.
      { ...run("retry", "wrote"), item_id: "restart" },
      { ...run("other", "wrote"), item_id: "elsewhere" },
      { ...run("old", "reviewed"), item_id: "unlinked", started_at: null, ended_at: null },
    );
    project.spendAttempts.push(
      attempt("run-1", 1, 2000),
      attempt("run-1", 2, null),
      attempt("run-2", 1, 2000),
      attempt("run-3", 1, 7, "unknown-model"),
      attempt("run-4", 1, null),
      attempt("repair", 1, 200),
      attempt("again", 1, 100),
      { ...attempt("retry", 1, 300), item_id: "restart" },
      { ...attempt("other", 1, 5000), item_id: "elsewhere" },
      { ...attempt("old", 1, null), item_id: "unlinked" },
    );
    const owner = principal("owner");
    const member = principal("member");
    const { database, grant } = memoryRepositories(owner.actor.actorId, project, []);
    grant(1);
    project.grants.set(member.actor.actorId, 2);
    serveSdk(
      {
        visibleProjects: () => [{ projectId, name: "One" }],
        clientAuth: (token) => ({
          authenticate: async () => ({
            ok: true,
            value: token === "token-owner" ? owner : token === "token-chat" ? chatOf(owner) : member,
          }),
        }),
      },
      spendBindings({ ...database, ...chatReach(database, async () => owner.actor) }),
    );
    const client = (who: string) => createClient({ baseUrl, projectId, token: `token-${who}` });
    const report = await client("owner").getItemRunHistory(item);
    const legacy = await client("owner").getItemRunSpend(item);
    expect(legacy.runs).toEqual(report.runs.map(({ conversation: _conversation, ...run }) => run));
    const costs = await client("owner").getProjectSpend();
    expect(report.starts).toBe(2);
    expect(report.runs.filter(({ conversation }) => conversation !== null)).toMatchObject([
      { runId: "repair", conversation: "round_resumed" },
      { runId: "again", conversation: "refused" },
    ]);
    expect(costs.tickets[0]?.total).toEqual(report.total);
    expect((await client("owner").getItemRunHistory("restart")).runs).toEqual(report.runs);
    const old = await client("owner").getItemRunHistory("unlinked");
    expect(costs.unlinked[0]?.total).toEqual(old.total);
    expect(old.runs).toMatchObject([
      { tryNumber: null, result: "not recorded", startedAt: null, countsComplete: false },
    ]);
    expect(report.total).toMatchObject({
      pricedUsd: "0.01",
      tokens: "4607",
      unpricedAttempts: 1,
      legacyTurnsWithoutReports: 2,
    });
    expect(report.runs).toMatchObject([
      {
        runId: "run-1",
        part: "wrote",
        tryNumber: 1,
        purpose: "first version",
        result: "change ready",
        newInputTokens: "2000",
        pricedUsd: "0.00",
        countsComplete: false,
        unpriced: false,
      },
      {
        runId: "run-2",
        part: "reviewed",
        purpose: "first review",
        result: "objected",
        startedAt: at,
        endedAt: at,
        pricedUsd: "0.00",
        countsComplete: true,
        unpriced: false,
      },
      { runId: "repair", purpose: "repair after review", result: "change ready" },
      { runId: "again", purpose: "second review", result: "passed" },
      { runId: "run-3", part: "helped", newInputTokens: "7", pricedUsd: null, countsComplete: true, unpriced: true },
      {
        runId: "run-4",
        part: "planned",
        purpose: "prepare brief",
        result: "cut off by a stop",
        newInputTokens: null,
        pricedUsd: null,
        countsComplete: false,
        unpriced: false,
      },
      {
        runId: "run-5",
        part: null,
        purpose: "not recorded",
        result: "never started",
        state: "failed",
        reason: "provision_failed",
        endedAt: null,
        newInputTokens: "0",
        cachedInputTokens: "0",
        outputTokens: "0",
        pricedUsd: "0.00",
        countsComplete: true,
        unpriced: false,
      },
      { runId: "adopted", result: "change ready" },
      { runId: "retry", tryNumber: 2, purpose: "after a restart" },
    ]);
    expect(await client("chat").getItemRunHistory(item)).toEqual(report);
    await expect(client("member").getItemRunHistory(item)).rejects.toMatchObject({
      problem: { code: "access_denied" },
    });
    await expect(client("owner").getItemRunHistory("item-other")).rejects.toMatchObject({
      problem: { code: "access_denied" },
    });
  });

  it("keeps the upper-bound marker on an unpriced agy model fallback", async () => {
    const project = openMemoryProject();
    const { projectId } = project;
    project.spendStarts.push({
      item_id: item,
      identifier: "example",
      connector_id: "tracker",
      source_object_id: "ticket-1",
      try_number: 1,
      work_type: null,
      cap: null,
      thresholds: null,
      entry: null,
    });
    project.spendRuns.push({ ...run("run-agy", "wrote", "gemini-4.1-hydrogen-low"), program: "agy" });
    project.spendAttempts.push({
      ...attempt("run-agy", 1, 350, "gemini-4.1-hydrogen-low"),
      provider: "agy",
      cached_input_tokens: "550",
      output_tokens: "255",
      cache_write_tokens: null,
      at_most: true,
    });
    const owner = principal("owner");
    const { database, grant } = memoryRepositories(owner.actor.actorId, project, []);
    grant(1);
    serveSdk(
      {
        visibleProjects: () => [{ projectId, name: "One" }],
        clientAuth: () => ({ authenticate: async () => ({ ok: true, value: owner }) }),
      },
      spendBindings({ ...database, ...chatReach(database, async () => owner.actor) }),
    );
    const client = createClient({ baseUrl, projectId, token: "token-owner" });
    const report = await client.getItemRunSpend(item);
    expect(report.total).toMatchObject({
      tokens: "1155",
      pricedUsd: null,
      unpricedAttempts: 1,
      atMost: true,
    });
    expect(report.runs).toMatchObject([
      {
        runId: "run-agy",
        program: "agy",
        model: "gemini-4.1-hydrogen-low",
        newInputTokens: "350",
        cachedInputTokens: "550",
        outputTokens: "255",
        pricedUsd: null,
        atMost: true,
        countsComplete: true,
        unpriced: true,
      },
    ]);
    const projectCosts = await client.getProjectSpend();
    expect(projectCosts.total.atMost).toBe(true);
    expect(projectCosts.tickets[0]?.total.atMost).toBe(true);
  });
});
