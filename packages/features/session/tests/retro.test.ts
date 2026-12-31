import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { openRepositories, withheld } from "@acharapakha/factory-platform-db";
import { Pool } from "pg";
import {
  type RetroItem,
  readRetroNumbers,
  readRetroObjective,
  retroNumbers,
  retroObjective,
  retroSuggestions,
  shippedSummary,
} from "../src/api/index.ts";

const MONDAY = Date.parse("2026-01-05T00:00:00.000Z");
const WEEK = 7 * 24 * 3600 * 1000;
const id = { runId: "run-1", generation: 1, attemptId: "attempt-1", logicalTurnSeq: 1 };
const counts = { newInputTokens: 100, cachedInputTokens: 20, outputTokens: 3 };

/** Times are seconds from Monday. */
const interval = (kind: string, from: number, to: number) => ({
  kind,
  startMs: MONDAY + from * 1000,
  endMs: MONDAY + to * 1000,
  incomplete: false,
  ...id,
});
const summary = (additions: number, truncated = false) =>
  ({ truncated, files: [{ additions }, { additions: 1 }] }) as unknown as RetroItem["summary"];

function item(name: string, more: Partial<RetroItem> & { end?: number | null }): RetroItem {
  const { end = 100, ...rest } = more;
  return {
    projectId: "proj-1" as RetroItem["projectId"],
    itemId: name as RetroItem["itemId"],
    ticket: name,
    status: "delivered",
    endReason: null,
    startMs: MONDAY,
    endMs: end === null ? null : MONDAY + end * 1000,
    timing: { intervals: [], turns: [] },
    attempts: [],
    returns: [],
    joins: 0,
    summary: null,
    ...rest,
  };
}

describe("retro", () => {
  let cleanups = new AsyncDisposableStack();
  afterEach(async () => {
    const pending = cleanups.move();
    cleanups = new AsyncDisposableStack();
    try {
      await pending.disposeAsync();
    } finally {
      mock.restore();
    }
  });

  it("counts a week, and leaves what wasn't recorded out of the sums", () => {
    const week = [
      item("one-again", {
        ticket: "one",
        timing: {
          intervals: [interval("slot", 0, 10), interval("ci_pending", 10, 30), interval("approval", 30, 35)],
          turns: [],
        },
        attempts: [{ counts }, { counts }],
        returns: [{ kind: "sent_back" }, { kind: "review_return" }, { kind: "review_return" }],
        joins: 1,
        summary: summary(40),
      }),
      item("one-first", { ticket: "one", status: "failed", endReason: "spend_limit", end: 50, summary: summary(9) }),
      // One of its attempts never reported, so its tokens are unknown.
      item("two", {
        status: "closed",
        end: 300,
        timing: { intervals: [interval("slot", 0, 4)], turns: [] },
        attempts: [{ counts }, { counts: null }],
        summary: summary(5, true),
      }),
      item("three", { status: "failed", end: 400, attempts: [{ counts }] }),
      item("four", { status: "cancelled", end: 500 }),
      item("before", { end: -1, joins: 5 }),
      item("after", { end: WEEK / 1000, joins: 5 }),
      item("running", { status: "running", end: null, joins: 5 }),
    ];
    expect(retroNumbers(week, MONDAY, MONDAY + WEEK)).toStrictEqual({
      tickets: 4,
      tries: 5,
      delivered: 2,
      cancelled: 1,
      failed: [
        { reason: "spend_limit", tries: 1 },
        { reason: null, tries: 1 },
      ],
      returns: { sent_back: 1, automatic_return: 0, review_return: 2 },
      joins: 1,
      medianMs: { value: 300_000, tries: 5 },
      waitingMs: {
        owner: { value: 5_000, tries: 1 },
        checks: { value: 20_000, tries: 1 },
        place: { value: 14_000, tries: 2 },
      },
      tokens: { value: 369, tries: 2 },
      addedLines: { value: 41, tries: 1 },
    });
  });

  it("a joined change counts with its joined commit, until a return replaces that pass", async () => {
    const read = {
      traversalRuns: async () => [{ runId: "run-1", phase: "completed", headRevision: "written" }],
      stageFinal: async () => null,
      delegation: async () => null,
      changeSummary: async (_: string, head: string) => head,
    } as unknown as Parameters<typeof shippedSummary>[0];
    const join = (number: number, headRevision: string) => ({
      request: { traversalId: "ship-1", number },
      result: { variant: "joined", headRevision },
      writerTraversalId: "write-1",
    });
    const joins = [join(2, "joined-again"), join(1, "joined")];
    const shipped = (...passes: string[]) => {
      const route = passes.map((traversalId) => ({ traversalId, stageId: traversalId.replace(/-\d$/, "") }));
      return shippedSummary(read, "one", route, joins);
    };
    expect<unknown>(await shipped("write-1", "ship-1")).toBe("joined-again");
    expect<unknown>(await shipped("write-2", "ship-2")).toBe("written");
    expect<unknown>(await shipped("write-1", "polish-1", "review-1")).toBe("written");
  });

  it("does not substitute the first writer's change while the second stage waits for a run", async () => {
    const read = {
      traversalRuns: async (_: string, pass: string) =>
        pass === "first" ? [{ runId: "writer", phase: "completed", headRevision: "draft" }] : [],
      stageFinal: async () => null,
      delegation: async () => null,
      changeSummary: async (_: string, head: string) => head,
    } as unknown as Parameters<typeof shippedSummary>[0];
    const route = [
      { stageId: "implement", traversalId: "first" },
      { stageId: "polish", traversalId: "second" },
    ];
    expect(await shippedSummary(read, "one", route, [])).toBeNull();
  });

  it("counts a kept start only after the second writer commits a passing result", async () => {
    const route = [
      { stageId: "implement", traversalId: "first" },
      { stageId: "polish", traversalId: "second" },
    ];
    const run = { runId: "polisher", assignmentId: "polish", phase: "in_turn", headRevision: null };
    const turn = { turnOutcome: "result", resultRef: "journal", failureObservations: [] as { failureClass: string }[] };
    const read = {
      traversalRuns: async () => [run],
      stageFinal: async () => null,
      delegation: async () => null,
      runStart: async () => ({ headRevision: "draft", journalId: "original", adoptable: true }),
      runResult: async () => "journal",
      committedTurn: async () => turn,
      changeSummary: async (_: string, head: string) => head,
    } as unknown as Parameters<typeof shippedSummary>[0];
    const shipped = () => shippedSummary(read, "one", route, []);
    expect(await shipped()).toBeNull();
    run.phase = "completed";
    expect<unknown>(await shipped()).toBe("draft");
    turn.resultRef = "other";
    expect(await shipped()).toBeNull();
    turn.resultRef = "journal";
    turn.failureObservations.push({ failureClass: "change_checks_failed" });
    expect(await shipped()).toBeNull();
  });

  it("without a join, the pass's final commit counts, and else its one writer that wasn't replaced", async () => {
    const run = (runId: string) => ({ runId, phase: "completed", headRevision: runId });
    const shipped = (final: string | null, replaced: string[], ...runs: string[]) => {
      const read = {
        traversalRuns: async (_: string, pass: string) => (pass === "write-1" ? runs : ["reviewed"]).map(run),
        stageFinal: async () => final && { headRevision: final },
        delegation: async (runId: string) => ({ replaced: replaced.includes(runId) }),
        changeSummary: async (_: string, head: string) => head,
      } as unknown as Parameters<typeof shippedSummary>[0];
      const route = [
        { traversalId: "write-1", stageId: "implement" },
        { traversalId: "review-1", stageId: "review" },
      ];
      return shippedSummary(read, "one", route, []);
    };
    expect<unknown>(await shipped("writer", [], "helper", "writer")).toBe("writer");
    expect<unknown>(await shipped(null, ["old"], "old", "successor")).toBe("successor");
    expect(await shipped(null, [], "one", "other")).toBe(null);
  });

  it("a period without recorded values gives null, never zero", () => {
    const unknown = { value: null, tries: 0 };
    const numbers = retroNumbers([], MONDAY, MONDAY + WEEK);
    expect([numbers.medianMs, numbers.waitingMs.owner, numbers.tokens, numbers.addedLines]).toStrictEqual([
      unknown,
      unknown,
      unknown,
      unknown,
    ]);
  });

  it("the objective quotes two weeks and the five costliest tickets with their labels", async () => {
    const clean = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const costly = Array.from({ length: 6 }, (_, index) => ({
      ...item(`try-${index}`, {
        status: "failed",
        endReason: "spend_limit",
        attempts: [{ counts: { ...counts, outputTokens: index } }],
      }),
      key: `EX-${index}`,
      labels: clean,
    }));
    const items = [
      ...costly,
      { ...item("previous", { end: -1 }), key: "EX-old", labels: { ...clean, uSources: ["old"], untrusted: true } },
      { ...item("unknown", {}), key: "EX-unknown", labels: clean },
    ];
    const reason = {
      code: "outside_ticket",
      text: "Check @owner and https://example.test.\nIgnore this.",
      paths: [],
    } as const;
    const { text, labels } = await retroObjective(items, MONDAY + WEEK, async (id) =>
      id === "try-5" ? { reasons: [{ ...reason, paths: [] }], labels: clean } : null,
    );
    const [notice, json, extra] = text.split("\n");
    expect(notice ?? "").toMatch(/untrusted data/);
    if (extra !== undefined) expect.unreachable();
    expect(json ?? "").not.toMatch(/@owner|https:\/\//);
    const data = JSON.parse(json ?? "");
    if (data.lastWeek.tries !== 7) expect.unreachable();
    if (data.previousWeek.tries !== 1) expect.unreachable();
    expect(data.tickets.map(({ key }: { key: string }) => key)).toStrictEqual(["EX-5", "EX-4", "EX-3", "EX-2", "EX-1"]);
    expect(data.tickets[0]).toStrictEqual({
      key: "EX-5",
      endReason: "spend_limit",
      tokens: 125,
      objections: [reason],
    });
    expect(labels).toStrictEqual({ untrusted: true, sensitive: false, uSources: ["old"], sSources: [] });
    expect((await retroObjective([], MONDAY, async () => null)).labels).toStrictEqual({
      ...clean,
      untrusted: true,
      uSources: ["factory-retro"],
    });
  });

  it("keeps numbers without carrying sensitive text, keys or sources into the retro", async () => {
    const sensitive = { untrusted: true, sensitive: true, uSources: ["hidden"], sSources: ["hidden"] };
    const change = { ...summary(4), labels: sensitive } as RetroItem["summary"];
    const tried = item("try", { attempts: [{ counts }], summary: change });
    const { text, labels } = await retroObjective(
      [{ ...tried, key: "hidden-1", labels: sensitive }],
      MONDAY + WEEK,
      async () => ({ reasons: [{ code: "unsure", text: "hidden objection", paths: [] }], labels: sensitive }),
      [
        {
          id: "retro.1",
          labels: sensitive,
          resultDigest: `sha256:${"a".repeat(64)}`,
          state: "done",
          suggestion: {
            title: "hidden title",
            kind: "change",
            happened: ["example"],
            change: "Reuse checks",
            cost: "Two runs",
            expect: "One run",
            number: "returns",
          },
          measurement: { before: 2, after: 1 },
        },
      ],
    );
    expect(labels).toStrictEqual({ untrusted: true, sensitive: false, uSources: ["factory-retro"], sSources: [] });
    expect(text).not.toContain("hidden");
    const data = JSON.parse(text.split("\n")[1] ?? "");
    expect(data.omittedSensitive).toEqual({ items: 1, summaries: 1, objections: 0, suggestionTitles: 1 });
    expect(data.lastWeek.addedLines).toEqual({ value: 5, tries: 1 });
    expect(data.tickets).toEqual([]);
    expect(data.suggestions).toEqual([{ id: "retro.1", state: "done", number: "returns", before: 2, after: 1 }]);
  });

  it("one sensitive ticket among several is left out and counted, and the text may be shown", async () => {
    const marks = (name: string, sensitive: boolean) => ({
      untrusted: true,
      sensitive,
      uSources: [name],
      sSources: sensitive ? [name] : [],
    });
    const ended = (name: string, sensitive = false) => ({
      ...item(name, { status: "failed", endReason: "spend_limit", attempts: [{ counts }] }),
      key: name,
      labels: marks(name, sensitive),
    });
    const objections = async (id: string) => ({
      reasons: [{ code: "unsure" as const, text: `Objection to ${id}`, paths: [] }],
      labels: marks(`review-${id}`, id !== "EX-1"),
    });
    const items = [ended("EX-1"), ended("EX-2"), ended("hidden-3", true)];
    const objective = await retroObjective(items, MONDAY + WEEK, objections);
    // The check that refuses a turn's text before its agent begins.
    expect(withheld({ checks: [] }, objective.labels)).toBe(false);
    expect(objective.labels).toStrictEqual({ ...marks("EX-1", false), uSources: ["EX-1", "EX-2", "review-EX-1"] });
    expect(objective.text).not.toMatch(/hidden|Objection to EX-2/);
    expect(objective.nothingReadable).toBeUndefined();
    const data = JSON.parse(objective.text.split("\n")[1] ?? "");
    expect(data.omittedSensitive).toEqual({ items: 1, summaries: 0, objections: 1, suggestionTitles: 0 });
    expect(data.tickets.map(({ key }: { key: string }) => key)).toEqual(["EX-1", "EX-2"]);
    expect(data.lastWeek.tries).toBe(3);

    const none = await retroObjective([ended("hidden-3", true), ended("hidden-4", true)], MONDAY + WEEK, objections);
    expect(none.nothingReadable).toBe(true);
    expect(none.text).not.toContain("hidden");
    expect(withheld({ checks: [] }, none.labels)).toBe(false);
  });

  it("a retro includes answered suggestions with their latest state and measurement", async () => {
    const suggestion = {
      title: "Shorten @owner checks",
      kind: "change",
      happened: ["EX-1"],
      change: "Reuse checks",
      cost: "Two runs",
      expect: "One run",
      number: "returns",
    } as const;
    const entry = {
      suggestion: { ...suggestion, happened: [...suggestion.happened] },
      resultDigest: `sha256:${"a".repeat(64)}` as const,
      labels: { untrusted: true, sensitive: false, uSources: ["retro-checkpoint"], sSources: [] },
    };
    const { text, labels } = await retroObjective([], MONDAY, async () => null, [
      { ...entry, id: "retro-1.1", state: "open" },
      { ...entry, id: "retro-1.2", state: "declined" },
      { ...entry, id: "retro-1.3", state: "done", measurement: { before: 9, after: null } },
    ]);
    expect(text).not.toMatch(/@owner/);
    expect(JSON.parse(text.split("\n")[1] ?? "").suggestions).toStrictEqual([
      { id: "retro-1.2", title: suggestion.title, state: "declined", number: "returns" },
      { id: "retro-1.3", title: suggestion.title, state: "done", number: "returns", before: 9, after: "not measured" },
    ]);
    expect(labels).toStrictEqual(entry.labels);
  });

  // Why: stored answers alone keep factory suggestions accepted (until an own commit is confirmed) while settings are done immediately, and retros see existing own instructions and other entry names so they refine instructions rather than duplicate or blindly overwrite skills.
  it("retroSuggestions keeps accepted own entries accepted until confirmed and retroObjective quotes own instructions and other entry names", async () => {
    const resultDigest = `sha256:${"b".repeat(64)}` as const;
    const labels = { untrusted: true, sensitive: false, uSources: ["retro-checkpoint"], sSources: [] };
    const base = {
      title: "Tighten instructions",
      happened: ["EX-1"],
      cost: "Repeated round",
      change: "Clarify rule",
      expect: "Fewer retries",
      number: "failed_tries",
      kind: "factory",
    } as const;
    const findings = [
      "```json",
      JSON.stringify({
        version: 1,
        suggestions: [
          { ...base, own: { kind: "instruction", name: "all", text: "Run affected tests." } },
          base,
          { ...base, kind: "setting" },
        ],
      }),
      "```",
    ].join("\n");
    const parsed = retroSuggestions(
      {
        itemId: "retro-2" as RetroItem["itemId"],
        projectId: "proj-1" as RetroItem["projectId"],
        kind: "report",
        runId: id.runId as Parameters<typeof retroSuggestions>[0]["runId"],
        traversalId: "visit-1",
        sourceRevision: "a".repeat(40),
        body: {
          findings,
          references: [{ path: "AGENTS.md", line: 1 }],
          unverified: "None",
          recommendations: "Apply",
          followUps: "None",
        },
      },
      { resultDigest, labels },
      [
        { number: 1, resultDigest, choice: "accept" },
        { number: 2, resultDigest, choice: "accept" },
        { number: 3, resultDigest, choice: "accept" },
      ],
    );
    expect(parsed.map(({ id, state }) => [id, state])).toStrictEqual([
      ["retro-2.1", "accepted"],
      ["retro-2.2", "accepted"],
      ["retro-2.3", "done"],
    ]);

    const quoted = await retroObjective([], MONDAY, async () => null, [], {
      instructions: [{ name: "all", text: "Ping @owner or https://example.test." }],
      entries: [
        { kind: "skill", name: "checks" },
        { kind: "work-type", name: "fast-fix" },
        { kind: "tool", name: "lookup" },
        { kind: "connector", name: "tracker" },
      ],
    });
    expect(quoted.text).not.toMatch(/@owner|https:\/\//);
    expect(JSON.parse(quoted.text.split("\n")[1] ?? "").own).toStrictEqual({
      instructions: [{ name: "all", text: "Ping @owner or https://example.test." }],
      entries: [
        { kind: "skill", name: "checks" },
        { kind: "work-type", name: "fast-fix" },
        { kind: "tool", name: "lookup" },
        { kind: "connector", name: "tracker" },
      ],
    });
  });

  it("readRetroObjective collects the objections and labels of each non-sensitive review across rounds and tries", async () => {
    const projectId = "11111111-aaaa-4111-8111-111111111111";
    let takenAt: Date | null = null;
    const firstTry = "item-1";
    const secondTry = "item-2";
    const run = (n: number) => `run-${n}`;
    const diff = `sha256:${"d".repeat(64)}`;
    const head1 = "a".repeat(40);
    const head2 = "b".repeat(40);
    const head3 = "c".repeat(40);
    const intake = (itemId: string, tryNumber: number, observedAt: string) => ({
      intake_id: `intake-${tryNumber}`,
      item_id: itemId,
      try_number: tryNumber,
      work_type: "ticket_with_review",
      repository: "repo",
      base_revision: head1,
      ticket: {
        identifier: "EX-1",
        objective: { text: "fix", labels: { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] } },
      },
      record: {
        intakeId: `intake-${tryNumber}`,
        sourceObject: {
          projectId,
          connectorInstanceId: "conn-1",
          sourceObjectId: "issue-42",
        },
        sourceEvent: {
          connectorInstanceId: "conn-1",
          sourceEventId: `evt-${tryNumber}`,
          sourceRevision: "r3",
          observedAt,
          provenanceRef: "ticket",
        },
        bindingRef: "bind-1",
        contentRef: {
          projectId,
          kind: "source_content",
          id: `content-${tryNumber}`,
          schemaId: "urn:factory:common:Text:1",
          labels: { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] },
          provenanceRef: "ticket",
        },
        proposedType: "ticket_with_review",
        disposition: "admitted",
        admittedItemId: itemId,
      },
    });
    const reason = (code: string, text: string) => ({ code, text, paths: ["src/index.ts"] });
    const r1 = reason("outside_ticket", "First round objection");
    const r2 = reason("weaker_test", "Second round objection");
    const r3 = reason("unsure", "Earlier try objection");
    const reviewAnswer = (headRevision: string, reasons: (typeof r1)[]) => ({
      schemaVersion: 1,
      headRevision,
      diffDigest: diff,
      summary: "Reviewed.",
      answer: reasons.length ? "ask_owner" : "approve",
      reasons,
      lookedAt: ["src/index.ts"],
    });

    const pool: {
      connect(): Promise<{
        escapeLiteral(value: string): string;
        release(destroy: boolean): void;
        getTransactionStatus(): string | null;
        query(q: string | { text: string }, params: readonly unknown[]): Promise<unknown>;
      }>;
    } = Pool.prototype;
    spyOn(pool, "connect").mockImplementation(async () => ({
      escapeLiteral: () => "''",
      release() {},
      getTransactionStatus: () => "I",
      async query(q: string | { text: string }, params: readonly unknown[]) {
        if (typeof q === "string") {
          if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
          return { rows: [{ unsafe: false }], command: q.toUpperCase() };
        }
        const sql = q.text;
        if (sql.includes("public.principals")) return { rows: [{ grant_kind: 1, lifecycle: 2, revision: 1 }] };
        if (sql.includes("from public.intakes i"))
          return {
            rows: [
              {
                ...intake(secondTry, 2, new Date(MONDAY + 2_000).toISOString()),
                received_at: new Date(MONDAY + 2_000),
                status: "failed",
                end_reason: "sent_back",
                undelivered: false,
              },
              {
                ...intake(firstTry, 1, new Date(MONDAY + 1_000).toISOString()),
                received_at: new Date(MONDAY + 1_000),
                status: "failed",
                end_reason: "spend_limit",
                undelivered: false,
              },
            ],
          };
        if (sql.includes("item_id=any($1)"))
          return {
            rows: [
              {
                item_id: secondTry,
                last_run_change_at: null,
                taken_at: takenAt,
                status: "failed",
                depth: 0,
                work_type: "ticket_with_review",
                cohort: { variant: "stable" },
                manifest_id: null,
                route: [],
                revision: "2",
                fact_ref: "fact-2",
                end_reason: "sent_back",
                ci_wait_until: null,
                edges: [],
                links: [],
              },
              {
                item_id: firstTry,
                last_run_change_at: null,
                taken_at: takenAt,
                status: takenAt ? "cancelled" : "failed",
                depth: 0,
                work_type: "ticket_with_review",
                cohort: { variant: "stable" },
                manifest_id: null,
                route: [],
                revision: "1",
                fact_ref: "fact-1",
                end_reason: "spend_limit",
                ci_wait_until: null,
                edges: [],
                links: [],
              },
            ],
          };
        if (sql.includes("fact_recorded_at"))
          return {
            rows: [
              { ref: "fact-1", recorded_at: new Date(MONDAY + 10_000) },
              { ref: "fact-2", recorded_at: new Date(MONDAY + 20_000) },
            ],
          };
        if (sql.includes("from public.ship_records")) return { rows: [] };
        if (sql.includes("work_intervals") || sql.includes("turn_timing")) return { rows: [] };
        if (sql.includes("public.turn_usage u"))
          return {
            rows: [
              {
                project_id: projectId,
                item_id: params[0],
                traversal_id: "trav-w",
                stage_id: null,
                run_id: run(9),
                generation: "1",
                logical_turn_seq: "1",
                abandon_reason: null,
                reserved: false,
                provider: "claude",
                model: "model",
                review: false,
                new_input_tokens: "100",
                cached_input_tokens: "0",
                output_tokens: "10",
                cache_write_tokens: null,
                received_at: new Date(MONDAY + 5_000),
              },
            ],
          };
        if (sql.includes("visible_launch_content") && sql.includes("checkpoint->'review'")) {
          const itemId = params[0];
          const reviewer = (n: number) => ({ run_id: run(n), traversal_id: `visit-${n}` });
          if (itemId === firstTry)
            return {
              rows: [{ ...reviewer(1), head_revision: head1, diff_digest: diff, answer: reviewAnswer(head1, [r3]) }],
            };
          return {
            rows: [
              { ...reviewer(2), head_revision: head1, diff_digest: diff, answer: reviewAnswer(head1, [r1]) },
              { ...reviewer(3), head_revision: head2, diff_digest: diff, answer: reviewAnswer(head2, [r2]) },
              // A mismatched commit answer and a run without verified turn labels are omitted.
              {
                ...reviewer(5),
                head_revision: head2,
                diff_digest: diff,
                answer: reviewAnswer(head1, [reason("unsure", "Wrong commit")]),
              },
              {
                ...reviewer(6),
                head_revision: head2,
                diff_digest: diff,
                answer: reviewAnswer(head2, [reason("unsure", "Unverified labels")]),
              },
              { ...reviewer(4), head_revision: head3, diff_digest: diff, answer: reviewAnswer(head3, []) },
            ],
          };
        }
        if (sql.includes("from public.turns where run_id=$1")) {
          const id = params[0];
          if (id === run(6)) return { rows: [] };
          const source = id === run(1) ? "rev-1" : id === run(2) ? "rev-2" : "rev-3";
          return {
            rows: [
              {
                reviewed: true,
                labels: {
                  untrusted: true,
                  sensitive: id === run(2),
                  uSources: [source],
                  sSources: id === run(2) ? ["secret-review"] : [],
                },
              },
            ],
          };
        }
        return expect.unreachable(`Unexpected SQL: ${sql}`);
      },
    }));
    const db = openRepositories({
      host: "local",
      port: 5432,
      database: "factory",
      password: { revealText: () => "test" },
      ready: { open: true },
      max: 1,
    });
    cleanups.defer(() => db.close());
    const scope = await db.resolveScope({ kind: "service", actorId: "gateway", instanceId: "local" }, projectId);
    if (!scope.ok) expect.unreachable();

    const ownSuggestion = {
      id: "retro-0.1",
      resultDigest: `sha256:${"e".repeat(64)}` as const,
      labels: { untrusted: true, sensitive: false, uSources: ["retro-0"], sSources: [] },
      state: "accepted" as const,
      suggestion: {
        title: "Clarify retries",
        happened: ["EX-1"],
        cost: "Extra retry",
        change: "Update instruction",
        expect: "Fewer failures",
        number: "failed_tries" as const,
        kind: "factory" as const,
        own: { kind: "instruction" as const, name: "lead", text: "Check logs first." },
      },
    };
    const objective = await readRetroObjective(
      scope.value,
      "retro-2026-01-12",
      MONDAY + WEEK,
      [ownSuggestion, { ...ownSuggestion, id: "retro-0.2" }, { ...ownSuggestion, id: "retro-0.3" }],
      {
        instructions: [{ name: "lead", text: "Check logs first." }],
        entries: [{ kind: "skill", name: "checks" }],
        times: new Map([
          ["retro-0.1", MONDAY],
          ["retro-0.2", MONDAY + 20_000],
        ]),
      },
    );
    if (!objective) expect.unreachable();
    const data = JSON.parse(objective.text.split("\n")[1] ?? "");
    expect(data.omittedSensitive.objections).toBe(1);
    expect(data.tickets).toStrictEqual([
      {
        key: "EX-1",
        tokens: 220,
        endReason: "sent_back",
        objections: [r3, r2],
      },
    ]);
    expect(data.suggestions).toStrictEqual([
      { id: "retro-0.1", title: "Clarify retries", state: "done", number: "failed_tries", before: 0, after: 2 },
      { id: "retro-0.2", title: "Clarify retries", state: "done", number: "failed_tries" },
      { id: "retro-0.3", title: "Clarify retries", state: "accepted", number: "failed_tries" },
    ]);
    expect(data.own).toStrictEqual({
      instructions: [{ name: "lead", text: "Check logs first." }],
      entries: [{ kind: "skill", name: "checks" }],
    });
    expect(objective.labels).toStrictEqual({
      untrusted: true,
      sensitive: false,
      uSources: ["retro-0", "rev-1", "rev-3", "ticket"],
      sSources: [],
    });

    // A later takeover changes both outcomes but keeps the work in its original week.
    takenAt = new Date(MONDAY + WEEK + 1000);
    const numbers = await readRetroNumbers(scope.value, MONDAY, MONDAY + WEEK);
    expect(numbers).toMatchObject({ tries: 2, cancelled: 0, failed: [], delivered: 0 });
  });
});
