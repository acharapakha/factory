import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as timers from "node:timers/promises";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import * as auth from "@acharapakha/factory-connectors/client-auth-file";
import * as linear from "@acharapakha/factory-connectors/linear-agent";
import {
  type Id,
  type Instant,
  type ItemId,
  type Labels,
  type ProjectId,
  type ResearchReport,
  type RunId,
  validateId,
  validateInstant,
  validateItemId,
  validateProjectId,
  validateRunId,
} from "@acharapakha/factory-contracts";
import { canonicalJson, digestBytes } from "@acharapakha/factory-contracts/digest";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import * as scan from "@acharapakha/factory-platform/scan";
import * as database from "@acharapakha/factory-platform-db";
import { ItemStartStore } from "@acharapakha/factory-platform-db/started-service-store";
import type {
  IssueFacts,
  WorkflowStateInfo,
  WorkSource,
  WorkSourceError,
  WorkSourceIssue,
  WorkSourceLiveFacts,
  WorkSourceRelation,
} from "@acharapakha/factory-ports/work-source";
import * as pg from "pg";
import { resultBindings } from "../src/bindings/result.ts";
import { principal } from "./fixtures/client-sessions.ts";
import { closeFixtures, fixtureCleanups } from "./fixtures/folder.ts";
import { serveSdk } from "./fixtures/http.ts";

const asId = (value: string): Id => {
  if (!validateId(value)) throw new Error(`Invalid Id: ${value}`);
  return value;
};
const asProjectId = (value: string): ProjectId => {
  if (!validateProjectId(value)) throw new Error(`Invalid ProjectId: ${value}`);
  return value;
};
const asItemId = (value: string): ItemId => {
  if (!validateItemId(value)) throw new Error(`Invalid ItemId: ${value}`);
  return value;
};
const asRunId = (value: string): RunId => {
  if (!validateRunId(value)) throw new Error(`Invalid RunId: ${value}`);
  return value;
};
const asInstant = (value: string): Instant => {
  if (!validateInstant(value)) throw new Error(`Invalid Instant: ${value}`);
  return value;
};

const PROJECT_ID = asProjectId("11111111-aaaa-4111-8111-111111111111");
const ORG = { id: "0a000000-0000-4000-8000-000000000001", slug: "org" };
const CONNECTOR_ID = `linear:agent:${ORG.id}:${ORG.slug}`;
const TEAM_ALLOWED = "7ea00000-0000-4000-8000-000000000001";
const TEAM_READ_ONLY = "7ea00000-0000-4000-8000-000000000002";
const LINEAR_PROJECT = "9a000000-0000-4000-8000-000000000001";
const BOOT_MS = Date.parse("2026-12-29T08:00:00.000Z");
const SECRET = "SECRET_CANARY_VALUE_987654";

const UNTRUSTED_ONLY: Labels = { untrusted: true, sensitive: false, uSources: ["src-u"], sSources: [] };
const SENSITIVE_ONLY: Labels = { untrusted: false, sensitive: true, uSources: [], sSources: ["src-s"] };
const BOTH_LABELS: Labels = { untrusted: true, sensitive: true, uSources: ["src-u"], sSources: ["src-s"] };

interface PlannedSpec {
  readonly itemId: string;
  readonly issueId: string;
  readonly key: string;
  readonly title: string;
  readonly teamId: string;
  readonly liveTeamId?: string;
  readonly linearProjectId?: string;
  readonly workType?: string;
  readonly status?: "delivered" | "closed" | "running";
  readonly deliveredOffsetMs: number;
  readonly findings: string;
  readonly labels: unknown;
}

const ticketEntry = (key: string, blockedBy: string[] = [], after = "Something.") => ({
  key,
  title: `Ticket ${key}`,
  today: "Nothing.",
  after,
  files: [`src/${key}.ts`],
  checks: [{ text: "It works", command: "pnpm run lint" }],
  blockedBy,
});

const validFindings = (entries = [ticketEntry("write", ["read"]), ticketEntry("read")]) =>
  `Plan findings.\n\n\`\`\`json\n${JSON.stringify({ version: 1, tickets: entries })}\n\`\`\`\n`;

function reportObject(itemId: string, findings: string): ResearchReport {
  return {
    kind: "report",
    projectId: PROJECT_ID,
    itemId: asItemId(itemId),
    traversalId: asId(`trv-${itemId}`),
    runId: asRunId(`run-${itemId}`),
    sourceRevision: asId("a".repeat(40)),
    body: {
      findings,
      references: [{ path: "src/index.ts", line: 1 }],
      unverified: "None.",
      recommendations: "Follow the plan.",
      followUps: "None.",
    },
  };
}

interface StoredIssue {
  id: string;
  identifier: string;
  teamId: string;
  projectId?: string;
  title: string;
  description: string;
  stateId: string;
  archived: boolean;
}

const realTimers = { ...timers };
const realDatabase = { ...database };
const realAuth = { ...auth };
const realLinear = { ...linear };
const realScan = { ...scan };
const realPg = { ...pg };

async function exercisePlan(scenario: string, env: NodeJS.ProcessEnv) {
  const events: string[] = [];
  const errors: string[] = [];
  const crashed = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  let stop: (() => void) | undefined;
  const output = spyOn(process.stderr, "write").mockImplementation((chunk) => {
    errors.push(String(chunk));
    return true;
  });
  try {
    const dataRoot = env.FACTORY_DATA_ROOT ?? "";
    const stateDumpFile = env.PLAN_STATE_DUMP ?? "";
    const seedFile = env.PLAN_SEED_STATE ?? "";
    const maxPasses = Number(env.PLAN_PASSES ?? "2");
    const record = (line: string) => events.push(line);

    jest.useFakeTimers({ now: BOOT_MS + Number(env.PLAN_CLOCK_OFFSET_MS ?? "0") });

    const statesOf = (teamId: string): WorkflowStateInfo[] => [
      { id: `${teamId.slice(-2)}-backlog`, teamId, name: "Backlog", category: "backlog" },
      { id: `${teamId.slice(-2)}-todo`, teamId, name: "Todo", category: "unstarted" },
      { id: `${teamId.slice(-2)}-started`, teamId, name: "In Progress", category: "started" },
      { id: `${teamId.slice(-2)}-done`, teamId, name: "Done", category: "completed" },
    ];

    const issues = new Map<string, StoredIssue>();
    const relations: { issueId: string; relatedIssueId: string }[] = [];
    let seq = 100;
    let mutations = 0;
    let createCalls = 0;
    const openedTeams: (readonly string[])[] = [];
    const issueReads: string[] = [];
    const liveFactPasses: number[] = [];

    if (seedFile && existsSync(seedFile)) {
      const seeded = JSON.parse(readFileSync(seedFile, "utf8")) as {
        issues: StoredIssue[];
        relations: { issueId: string; relatedIssueId: string }[];
        seq: number;
      };
      for (const issue of seeded.issues) issues.set(issue.id, issue);
      relations.push(...seeded.relations);
      seq = seeded.seq;
    }

    const specs: PlannedSpec[] = (() => {
      switch (scenario) {
        case "invalid-approved":
        case "passed":
        case "rejected":
        case "wrong-digest":
        case "main":
          return [
            {
              itemId: "item-old",
              issueId: "15500000-0000-4000-8000-000000000001",
              key: "DOC-1",
              title: "Plan: Old plan",
              teamId: TEAM_ALLOWED,
              linearProjectId: LINEAR_PROJECT,
              deliveredOffsetMs: -60_000,
              findings: validFindings([ticketEntry("old-one")]),
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-no-perm",
              issueId: "15500000-0000-4000-8000-000000000002",
              key: "OPS-1",
              title: "Plan: Unpermitted team",
              teamId: TEAM_READ_ONLY,
              deliveredOffsetMs: 1_000,
              findings: validFindings([ticketEntry("ops-one")]),
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-no-list",
              issueId: "15500000-0000-4000-8000-000000000003",
              key: "DOC-2",
              title: "Plan: Without a list",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 2_000,
              findings: "Findings with no json block at all.",
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-other-research",
              issueId: "15500000-0000-4000-8000-000000000004",
              key: "DOC-3",
              title: "A plan: Only mentions a plan",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 3_000,
              findings: validFindings([ticketEntry("not-a-plan")]),
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-good",
              issueId: "15500000-0000-4000-8000-000000000005",
              key: "DOC-4",
              title: "Plan: Build feature",
              ...(scenario === "passed" && { status: "running" }),
              teamId: TEAM_ALLOWED,
              linearProjectId: LINEAR_PROJECT,
              deliveredOffsetMs: 4_000,
              findings:
                scenario === "invalid-approved"
                  ? "No usable ticket list."
                  : scenario === "rejected"
                    ? validFindings([ticketEntry("draft")])
                    : validFindings(),
              labels: UNTRUSTED_ONLY,
            },
          ];
        case "unknown-visibility":
        case "unknown-members":
          return [
            {
              itemId: "item-unknown",
              issueId: "15500000-0000-4000-8000-000000000010",
              key: "DOC-10",
              title: "Plan: Closed tracker required",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 1_000,
              findings: validFindings([ticketEntry("alpha")]),
              labels: UNTRUSTED_ONLY,
            },
          ];
        case "unknown-recovery":
          return [
            {
              itemId: "item-fresh",
              issueId: "15500000-0000-4000-8000-000000000011",
              key: "DOC-11",
              title: "Plan: Fresh plan during outage",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 1_000,
              findings: validFindings([ticketEntry("write", ["read"]), ticketEntry("read")]),
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-half",
              issueId: "15500000-0000-4000-8000-000000000012",
              key: "DOC-12",
              title: "Plan: Half-published plan during outage",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 2_000,
              findings: validFindings([ticketEntry("write", ["read"]), ticketEntry("read")]),
              labels: UNTRUSTED_ONLY,
            },
          ];
        case "labels":
          return [
            {
              itemId: "item-both-labels",
              issueId: "15500000-0000-4000-8000-000000000021",
              key: "DOC-21",
              title: "Plan: Both labels",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 1_000,
              findings: validFindings([ticketEntry("both")]),
              labels: BOTH_LABELS,
            },
            {
              itemId: "item-missing-labels",
              issueId: "15500000-0000-4000-8000-000000000022",
              key: "DOC-22",
              title: "Plan: Missing labels",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 2_000,
              findings: validFindings([ticketEntry("missing")]),
              labels: null,
            },
            {
              itemId: "item-unreadable-labels",
              issueId: "15500000-0000-4000-8000-000000000025",
              key: "DOC-25",
              title: "Plan: Unreadable labels",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 2_500,
              findings: validFindings([ticketEntry("unreadable")]),
              labels: { untrusted: false },
            },
            {
              itemId: "item-untrusted-only",
              issueId: "15500000-0000-4000-8000-000000000023",
              key: "DOC-23",
              title: "Plan: Untrusted only",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 3_000,
              findings: validFindings([ticketEntry("only-u")]),
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-sensitive-only",
              issueId: "15500000-0000-4000-8000-000000000024",
              title: "Plan: Sensitive only",
              key: "DOC-24",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 4_000,
              findings: validFindings([ticketEntry("only-s")]),
              labels: SENSITIVE_ONLY,
            },
          ];
        case "team-and-links":
        case "link-blocked-moved":
          return [
            {
              itemId: "item-moved-plan",
              issueId: "15500000-0000-4000-8000-000000000031",
              key: "DOC-31",
              title: "Plan: Moved to read-only team",
              teamId: TEAM_ALLOWED,
              liveTeamId: TEAM_READ_ONLY,
              deliveredOffsetMs: 1_000,
              findings: validFindings([ticketEntry("never-created")]),
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-link-guard",
              issueId: "15500000-0000-4000-8000-000000000032",
              key: "DOC-32",
              title: "Plan: Guard link ends",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 2_000,
              findings: validFindings([ticketEntry("write", ["read"]), ticketEntry("read")]),
              labels: UNTRUSTED_ONLY,
            },
          ];
        case "secrets":
          return [
            {
              itemId: "item-escaped-secret",
              issueId: "15500000-0000-4000-8000-000000000041",
              key: "DOC-41",
              title: "Plan: Escaped secret in ticket",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 1_000,
              // Escaped in the raw JSON block so only decoding the ticket reveals the exact canary.
              findings: validFindings([ticketEntry("leak")]).replace("Something.", `\\u0053${SECRET.slice(1)}`),
              labels: UNTRUSTED_ONLY,
            },
            {
              itemId: "item-secret-in-problem",
              issueId: "15500000-0000-4000-8000-000000000042",
              key: "DOC-42",
              title: "Plan: Secret in invalid list field",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 2_000,
              findings: `\`\`\`json\n{"version":1,"tickets":[],"${SECRET}":1}\n\`\`\`\n`,
              labels: UNTRUSTED_ONLY,
            },
          ];
        case "retry-generated-id":
        case "retry-pinned-id":
        case "retry-certain-fail":
        case "retry-crash-lag":
        case "retry-after-crash":
        case "changed-ticket-resume":
          return [
            {
              itemId: "item-retry",
              issueId: "15500000-0000-4000-8000-000000000051",
              key: "DOC-51",
              title: "Plan: Resumable plan",
              teamId: TEAM_ALLOWED,
              deliveredOffsetMs: 1_000,
              findings: validFindings([ticketEntry("write", ["read"]), ticketEntry("read")]),
              labels: UNTRUSTED_ONLY,
            },
          ];
        default:
          return [];
      }
    })();

    const store = fsArtifactStore({ root: join(dataRoot, "artifacts") });
    const digests = new Map<string, `sha256:${string}`>();
    for (const spec of specs) {
      if (!issues.has(spec.issueId)) {
        issues.set(spec.issueId, {
          id: spec.issueId,
          identifier: spec.key,
          teamId: spec.liveTeamId ?? spec.teamId,
          ...(spec.linearProjectId !== undefined && { projectId: spec.linearProjectId }),
          title: spec.title,
          description: "Goal",
          stateId: `${(spec.liveTeamId ?? spec.teamId).slice(-2)}-started`,
          archived: false,
        });
      }
      const report = reportObject(spec.itemId, spec.findings);
      const bytes = Buffer.from(canonicalJson({ ...report }));
      const digest = digestBytes(bytes);
      const put = await store.put(PROJECT_ID, bytes, digest);
      if (!put.ok) expect.unreachable();
      digests.set(spec.itemId, digest);
    }
    // Also place a decoy ticket in TEAM_READ_ONLY that happens to share DOC-31's key, so looking up by key instead of ID would hit it.
    if (scenario === "team-and-links") {
      issues.set("15500000-0000-4000-8000-000000000099", {
        id: "15500000-0000-4000-8000-000000000099",
        identifier: "DOC-32",
        teamId: TEAM_READ_ONLY,
        title: "Wrong ticket with same key",
        description: "Decoy",
        stateId: `${TEAM_READ_ONLY.slice(-2)}-todo`,
        archived: false,
      });
    }

    let planPasses = 0;
    let stopping = false;
    const stopped = Promise.withResolvers<void>();
    const httpChecked = Promise.withResolvers<void>();
    if (env.PLAN_CHECK_HTTP !== "1") httpChecked.resolve();

    const stopService = () => {
      if (stopping) return;
      stopping = true;
      stopped.resolve();
      void httpChecked.promise.then(() => {
        if (stateDumpFile) {
          writeFileSync(
            stateDumpFile,
            JSON.stringify({
              issues: [...issues.values()],
              relations,
              seq,
              mutations,
              openedTeams,
              issueReads,
              liveFactPasses,
            }),
          );
        }
        stop?.();
      });
    };

    mock.module("node:timers/promises", () => ({
      ...realTimers,
      setTimeout: async (ms: number, value?: unknown) => {
        if (ms < 60_000) return realTimers.setTimeout(ms, value);
        if (value !== "plans") {
          await stopped.promise;
          return value;
        }
        planPasses += 1;
        record(`pass ${planPasses}`);
        if (planPasses >= maxPasses) {
          stopService();
          await realTimers.setImmediate();
          return value;
        }
        // Advancing the fake clock also expires deadlines on in-flight SDK requests.
        await httpChecked.promise;
        jest.advanceTimersByTime(ms);
        await realTimers.setImmediate();
        return value;
      },
    }));

    const routeOf = ({ itemId }: PlannedSpec) => [
      { stageId: "investigate", traversalId: `trv-${itemId}`, traversalSeq: 2 },
      ...(scenario === "main" && itemId === "item-good"
        ? []
        : [{ stageId: "review", traversalId: `review-${itemId}`, traversalSeq: 3 }]),
    ];
    const intakeOf = (spec: PlannedSpec): database.Intake => ({
      itemId: asItemId(spec.itemId),
      tryNumber: 1,
      workType: asId(spec.workType ?? "research"),
      repository: "octo/repo",
      baseRevision: "a".repeat(40),
      record: {
        intakeId: asId(`intake-${spec.itemId}`),
        sourceObject: {
          projectId: PROJECT_ID,
          connectorInstanceId: asId(CONNECTOR_ID),
          sourceObjectId: asId(spec.issueId),
        },
        sourceEvent: {
          connectorInstanceId: asId(CONNECTOR_ID),
          sourceEventId: asId(`ev-${spec.itemId}`),
          observedAt: asInstant(new Date(BOOT_MS - 120_000).toISOString()),
          provenanceRef: asId(`prov-${spec.itemId}`),
        },
        bindingRef: asId("binding-1"),
        contentRef: {
          projectId: PROJECT_ID,
          kind: "intake-content",
          id: asId(`content-${spec.itemId}`),
          schemaId: "urn:factory:intake:Content:1",
          labels: UNTRUSTED_ONLY,
          provenanceRef: asId(`prov-${spec.itemId}`),
        },
        disposition: "admitted",
        admittedItemId: asItemId(spec.itemId),
      },
      ticket: {
        identifier: asId(spec.key),
        title: spec.title,
        tracker: { teamId: asId(spec.teamId), stateId: asId(`${spec.teamId.slice(-2)}-todo`) },
        objective: { text: "Goal", labels: UNTRUSTED_ONLY },
      },
    });

    const connection = {
      escapeLiteral: () => "''",
      release() {},
      getTransactionStatus: () => "I",
      async query(q: string | { text: string }, params?: readonly unknown[]) {
        if (typeof q !== "string") {
          if (q.text.includes("public.principals")) return { rows: [{ grant_kind: 1, lifecycle: 2, revision: 1 }] };
          if (q.text.includes("select t.checkpoint_id")) {
            const itemId = String(params?.[0] ?? "");
            const spec = specs.find((s) => s.itemId === itemId);
            const resultDigest = digests.get(itemId);
            return {
              rows:
                spec && resultDigest
                  ? [
                      {
                        checkpoint_id: `art-${itemId}`,
                        run_id: `run-${itemId}`,
                        traversal_id: `trv-${itemId}`,
                        digest: resultDigest,
                        labels: spec.labels,
                      },
                    ]
                  : [],
            };
          }
          return { rows: [] };
        }
        if (q.startsWith("begin ")) return [{}, {}, { rows: [{ unsafe: false }] }];
        return { rows: [{ unsafe: false }], command: q.toUpperCase() };
      },
    };
    class ResearchPool {
      on() {
        return this;
      }
      async connect() {
        return connection;
      }
      async end() {}
    }
    mock.module("pg", () => ({ ...realPg, Pool: ResearchPool }));
    const sqlRepos = realDatabase.openRepositories({
      host: "local",
      port: 5432,
      database: "factory",
      password: { revealText: () => "test" },
      ready: { open: true },
      max: 1,
    });
    const sqlScope = await sqlRepos.resolveScope(
      { kind: "service", actorId: "gateway", instanceId: "instance" },
      PROJECT_ID,
    );
    if (!sqlScope.ok) expect.unreachable();
    const sqlContext = sqlScope.value;

    mock.module("@acharapakha/factory-platform-db", () => ({
      ...realDatabase,
      readiness: () => ({ selfCheck: () => true, close() {} }),
      keepReady: () => () => {},
      openRepositories: () => ({
        resolveScope: async () => ({ ok: true, value: { projectId: PROJECT_ID } }),
        listProjects: async () => [PROJECT_ID],
        close: async () => {
          await sqlRepos.close();
          record("closed");
          closed.resolve();
        },
      }),
      isProjectActive: async () => true,
      isOwner: () => true,
      readProjectSetup: async () => ({
        digest: "setup-1",
        snapshot: { values: { "project.bindings.{role}": {}, "item.history_soft_limit": 1000 } },
        setup: {
          provider: "claude",
          profileId: "default",
          workType: "ticket_without_validation",
          allowedTeamIds: [TEAM_ALLOWED, TEAM_READ_ONLY],
          configuration: {
            connectors: [{ port: "work-source", connector: "connector-linear", connectorInstanceId: CONNECTOR_ID }],
          },
        },
      }),
      settleTrackerUpdates: async () => [],
      reconcileTrackerUpdates: async () => [],
      readTogether: async (_ctx: unknown, fn: (reads: Record<string, unknown>) => Promise<unknown>) =>
        fn({
          startedWork: async (after: string | null) => {
            if (after !== null) return [];
            return [...specs].reverse().map((spec) => {
              const intake = intakeOf(spec);
              const movedAt = new Date(BOOT_MS + spec.deliveredOffsetMs);
              return {
                itemId: spec.itemId,
                ticket: intake.ticket,
                startedAt: new Date(BOOT_MS - 120_000),
                work: {
                  item: {
                    itemId: spec.itemId,
                    workType: spec.workType ?? "research",
                    status: spec.status ?? "delivered",
                    route: routeOf(spec),
                    revision: 2,
                    factRef: `fact-${spec.itemId}`,
                    endReason: null,
                    ciWaitUntil: null,
                  },
                  movedAt,
                  intake: { ...intake, status: spec.status ?? "delivered", endReason: null, undelivered: false },
                  runs: [],
                },
              };
            });
          },
          deliveredAt: async (itemId: string) => {
            const spec = specs.find((s) => s.itemId === itemId);
            return spec ? new Date(BOOT_MS + spec.deliveredOffsetMs) : null;
          },
          item: async (itemId: string) => {
            const spec = specs.find((s) => s.itemId === itemId);
            return spec
              ? {
                  itemId,
                  workType: spec.workType ?? "research",
                  status: spec.status ?? "delivered",
                  route: routeOf(spec),
                  revision: 2,
                }
              : null;
          },
          intake: async (itemId: string) => {
            const spec = specs.find((s) => s.itemId === itemId);
            return spec ? intakeOf(spec) : null;
          },
          researchBrief: (itemId: string) =>
            realDatabase.readTogether(sqlContext, (read) => read.researchBrief(itemId)),
          stageOutputs: async (itemId: string) => {
            const report = await realDatabase.readTogether(sqlContext, (read) => read.researchReport(itemId));
            return report
              ? [{ outputId: "report", outputRef: report.artifactId, traversalId: `review-${itemId}` }]
              : [];
          },
          review: async (itemId: string) => {
            if (scenario === "main" && itemId === "item-good") return null;
            const headRevision = "a".repeat(40);
            return {
              traversalId: `review-${itemId}`,
              runId: `review-run-${itemId}`,
              phase: "completed",
              headRevision,
              answer: {
                schemaVersion: 1,
                summary: itemId === "item-old" ? SECRET : "Checked the plan.",
                lookedAt: ["write"],
                headRevision,
                diffDigest: scenario === "wrong-digest" ? digestBytes(Buffer.from("other list")) : digests.get(itemId),
                answer: scenario === "rejected" ? "ask_owner" : "approve",
                reasons:
                  scenario === "rejected"
                    ? [
                        {
                          code: "instructions_in_data",
                          text: "One ticket follows orders from a source.",
                          paths: ["write"],
                        },
                      ]
                    : [],
              },
            };
          },
          traversalRuns: async (itemId: string, traversalId: string) =>
            traversalId.startsWith("review-")
              ? [{ runId: `review-run-${itemId}`, provider: "codex" }]
              : [{ runId: `run-${itemId}`, provider: "claude" }],
          researchReport: (itemId: string) =>
            realDatabase.readTogether(sqlContext, (read) => read.researchReport(itemId)),
          direction: async () => null,
        }),
    }));

    mock.module("@acharapakha/factory-platform/scan", () => ({
      ...realScan,
      openScanner: async () => ({
        ok: true,
        value: {
          scan: async (bytes: Uint8Array) => ({
            ok: true,
            value: Buffer.from(bytes).toString("utf8").includes(SECRET) ? [{ ruleId: "test-secret" }] : [],
          }),
        },
      }),
    }));

    const ownerPrincipal = principal("owner");
    mock.module("@acharapakha/factory-connectors/client-auth-file", () => ({
      ...realAuth,
      deviceLogins: () => ({
        owner: async () => ownerPrincipal,
        clientAuth: () => ({ authenticate: async () => ({ ok: true, value: ownerPrincipal }) }),
      }),
    }));
    const revealText = () => "synthetic-runner-key-value";
    const fileSecretStore = () => ({
      get: async () => ({ ok: true, value: { revealText, reveal: () => Buffer.from(revealText()) } }),
    });
    mock.module("@acharapakha/factory-connectors/secrets-file", () => ({ fileSecretStore }));

    const realRenderer = realLinear.linearAgentWorkSource({
      instanceId: CONNECTOR_ID,
      organization: ORG,
      allowedTeamIds: [TEAM_ALLOWED, TEAM_READ_ONLY],
      agent: { executable: "/unused", pluginDir: "/unused", plugin: "tickets", server: "linear" },
      run: async () => ({ code: 1, stdout: "" }),
    });

    const toWorkSourceIssue = (stored: StoredIssue): WorkSourceIssue => {
      const state = statesOf(stored.teamId).find((s) => s.id === stored.stateId) ?? {
        id: stored.stateId,
        teamId: stored.teamId,
        name: "Backlog",
        category: "backlog" as const,
      };
      const issueRelations: WorkSourceRelation[] = relations.flatMap((rel): WorkSourceRelation[] => {
        if (rel.issueId === stored.id) {
          return [
            {
              id: `${rel.issueId}:blocks:${rel.relatedIssueId}`,
              direction: "forward" as const,
              type: "blocks" as const,
              issueId: rel.issueId,
              relatedIssueId: rel.relatedIssueId,
            },
          ];
        }
        if (rel.relatedIssueId === stored.id) {
          return [
            {
              id: `${rel.issueId}:blocks:${rel.relatedIssueId}`,
              direction: "inverse" as const,
              type: "blocks" as const,
              issueId: rel.issueId,
              relatedIssueId: rel.relatedIssueId,
            },
          ];
        }
        return [];
      });
      return {
        id: stored.id,
        identifier: stored.identifier,
        teamId: stored.teamId,
        ...(stored.projectId !== undefined && { projectId: stored.projectId }),
        title: stored.title,
        description: stored.description,
        state,
        labelIds: [],
        priority: 0,
        archived: stored.archived,
        createdAtMs: BOOT_MS,
        updatedAtMs: BOOT_MS,
        sourceRevision: "1",
        authorship: {
          connectorInstanceId: CONNECTOR_ID,
          objectKind: "issue",
          sourceObjectId: stored.id,
          sourceRevision: "1",
          verdict: "unattributed",
          unattributedReason: "edited_unverified",
        },
        comments: [],
        relations: issueRelations,
      };
    };

    mock.module("@acharapakha/factory-connectors/linear-agent", () => ({
      ...realLinear,
      linearAgentWorkSource: (
        options: linear.LinearAgentOptions,
      ): WorkSource & {
        getIssueFacts: (
          ids: readonly string[],
        ) => Promise<{ ok: true; value: readonly IssueFacts[] } | { ok: false; error: WorkSourceError }>;
        stopReads: () => void;
        dispose: () => Promise<void>;
      } => {
        const scopedTeams = [...options.allowedTeamIds];
        openedTeams.push(scopedTeams);
        const notFound = (resource: "issue" | "team", id: string) =>
          ({ ok: false, error: { kind: "not_found", resource, id } }) as const;
        return {
          capabilities: () => ({
            ...realRenderer.capabilities(),
            ...(scenario === "retry-pinned-id" && { clientSuppliedIds: true }),
          }),
          effectDeclarations: () => realRenderer.effectDeclarations(),
          health: async () => ({ status: "ok", workspaceId: ORG.id, actorId: "acct-1", actorKind: "service" }),
          render: (dest, payload, labels) => realRenderer.render(dest, payload, labels),
          liveFacts: async (target) => {
            const teamId = target.kind === "team" ? target.teamId : "";
            if (!scopedTeams.includes(teamId)) return notFound("team", teamId);
            const currentPass = planPasses + 1;
            liveFactPasses.push(currentPass);
            const transientUnknown = scenario === "unknown-recovery" && currentPass === 1;
            const live: WorkSourceLiveFacts = {
              teamVisibility: scenario === "unknown-visibility" || transientUnknown ? "unknown" : "private",
              audience:
                scenario === "unknown-members" ? "unknown" : { memberAccountIds: ["member-1"], hasGuests: false },
              integrations: "unknown",
              checkedAtMs: Date.now(),
            };
            return { ok: true, value: live };
          },
          getIssue: async (ref) => {
            issueReads.push(ref.kind === "id" ? `id:${ref.id}` : `key:${ref.identifier}`);
            const found =
              ref.kind === "id"
                ? issues.get(ref.id)
                : [...issues.values()].find((item) => item.identifier === ref.identifier);
            if (!found || !scopedTeams.includes(found.teamId)) {
              return notFound("issue", ref.kind === "id" ? ref.id : ref.identifier);
            }
            return { ok: true, value: toWorkSourceIssue(found) };
          },
          getIssueFacts: async (ids) => {
            const out: IssueFacts[] = [];
            for (const id of ids) {
              const found = issues.get(id);
              if (!found || !scopedTeams.includes(found.teamId)) return notFound("issue", id);
              const full = toWorkSourceIssue(found);
              out.push({
                id: full.id,
                identifier: full.identifier,
                teamId: full.teamId,
                category: full.state.category,
                archived: full.archived,
                sourceRevision: full.sourceRevision,
                relations: full.relations,
              });
            }
            return { ok: true, value: out };
          },
          listIssues: async (query) => {
            if (scenario === "retry-after-crash") {
              // Simulate search lag so any second creation attempt would not be stopped by listIssues alone.
              return { ok: true, value: { issues: [], endCursor: null, hasNextPage: false } };
            }
            const teams = query.teamIds ?? scopedTeams;
            const prefix = query.markerPrefix ?? "";
            const matched = [...issues.values()]
              .filter((item) => teams.includes(item.teamId) && scopedTeams.includes(item.teamId))
              .filter((item) => scenario !== "retry-pinned-id" || createCalls >= 3 || item.title !== "Ticket write")
              .filter((item) => prefix === "" || item.description.includes(`factory:key=${prefix}`))
              .map(toWorkSourceIssue);
            return { ok: true, value: { issues: matched, endCursor: null, hasNextPage: false } };
          },
          listQueue: async () => ({
            ok: true,
            value: { tickets: [], complete: true, backlog: { count: 0, complete: true } },
          }),
          listWorkflowStates: async (teamId) => {
            if (!scopedTeams.includes(teamId)) return notFound("team", teamId);
            return { ok: true, value: statesOf(teamId) };
          },
          authenticateWebhook: (input) => realRenderer.authenticateWebhook(input),
          resolveWebhookScope: (event) => realRenderer.resolveWebhookScope(event),
          pollChanges: (cursor) => realRenderer.pollChanges(cursor),
          createIssue: async ({ rendered, clientIssueId }) => {
            const fields = rendered.renderedFields;
            if (fields.kind !== "create_issue") {
              return { ok: false, error: { kind: "invalid_input", field: "kind", reason: "wrong kind" } };
            }
            createCalls += 1;
            if (scenario === "retry-certain-fail" && createCalls <= 2 && fields.title === "Ticket write") {
              return { ok: false, error: { kind: "rate_limited", retryAfterMs: 1_000, notSent: true } };
            }
            if (scenario === "retry-generated-id" && fields.title === "Ticket write") {
              expect(clientIssueId).toBeUndefined();
              if (createCalls === 2)
                return {
                  ok: false,
                  error: { kind: "ambiguous_uncertain", operation: "createIssue", reason: "lost reply" },
                };
            }
            const existing = clientIssueId && issues.get(clientIssueId);
            if (existing) {
              return {
                ok: true,
                value: {
                  issueId: existing.id,
                  identifier: existing.identifier,
                  teamId: existing.teamId,
                  sourceRevision: "1",
                  updatedAtMs: Date.now(),
                },
              };
            }
            seq += 1;
            const id = clientIssueId ?? `15500000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
            const identifier = `DOC-${seq}`;
            const created: StoredIssue = {
              id,
              identifier,
              teamId: fields.teamId,
              ...(fields.projectId !== undefined && { projectId: fields.projectId }),
              title: fields.title,
              description: fields.description,
              stateId: fields.stateId ?? `${fields.teamId.slice(-2)}-backlog`,
              archived: false,
            };
            issues.set(id, created);
            mutations += 1;
            if (scenario === "retry-pinned-id" && fields.title === "Ticket write") {
              return {
                ok: false,
                error: { kind: "ambiguous_uncertain", operation: "createIssue", reason: "lost reply" },
              };
            }
            if (scenario === "retry-crash-lag" && fields.title === "Ticket write") {
              if (stateDumpFile) {
                writeFileSync(
                  stateDumpFile,
                  JSON.stringify({
                    issues: [...issues.values()],
                    relations,
                    seq,
                    mutations,
                    openedTeams,
                    issueReads,
                    liveFactPasses,
                  }),
                );
              }
              stop?.();
              await sqlRepos.close();
              crashed.resolve();
              // The mutation landed, but the publisher never got its response.
              return await new Promise<never>(() => {});
            }
            if (
              (scenario === "team-and-links" && fields.title === "Ticket read") ||
              (scenario === "link-blocked-moved" && fields.title === "Ticket write")
            ) {
              created.teamId = TEAM_READ_ONLY;
            }
            return {
              ok: true,
              value: { issueId: id, identifier, teamId: fields.teamId, sourceRevision: "1", updatedAtMs: Date.now() },
            };
          },
          updateIssue: async () => ({
            ok: false,
            error: { kind: "forbidden", reason: "updateIssue must not be called" },
          }),
          updateIssueStatus: async ({ issueId, stateId }) => {
            const issue = issues.get(issueId);
            if (!issue || (scenario === "passed" && relations.length !== 1))
              throw new Error("Status write before confirming links");
            issue.stateId = stateId;
            mutations += 1;
            return {
              ok: true,
              value: {
                issueId,
                identifier: issue.identifier,
                teamId: issue.teamId,
                sourceRevision: "2",
                updatedAtMs: Date.now(),
              },
            };
          },
          createComment: async () => ({
            ok: false,
            error: { kind: "forbidden", reason: "createComment must not be called" },
          }),
          createBlockingRelation: async ({ issueId, relatedIssueId }) => {
            // Deliberately do not check scopedTeams here, to prove the caller checks both ends before calling this.
            const exists = relations.some((r) => r.issueId === issueId && r.relatedIssueId === relatedIssueId);
            if (!exists) {
              relations.push({ issueId, relatedIssueId });
              mutations += 1;
            }
            return {
              ok: true,
              value: {
                relationId: `${issueId}:blocks:${relatedIssueId}`,
                issueId,
                relatedIssueId,
                relationType: "blocks",
              },
            };
          },
          probe: (query) => realRenderer.probe(query),
          stopReads() {},
          dispose: async () => {},
        };
      },
    }));

    const { serve } = await import("../src/bindings/serve.ts");
    await serve(
      env,
      {
        listen: async ({ host: _host, port: _port, ...http }, bindings) => {
          if (env.PLAN_CHECK_HTTP === "1") serveSdk(http, bindings);
          return {
            address: () => ({ address: "127.0.0.1", family: "IPv4", port: 8080 }),
            close: (done) => done(),
            closeIdleConnections() {},
            closeAllConnections() {},
          };
        },
      },
      {
        out() {},
        err: (line) => {
          errors.push(line);
        },
        onSignal: (_signal, handler) => {
          stop = handler;
        },
      },
    );
    try {
      if (env.PLAN_CHECK_HTTP === "1") {
        const client = createClient({ baseUrl: "http://127.0.0.1:8080", token: "token-owner", projectId: PROJECT_ID });
        for (const spec of specs) {
          if (
            spec.itemId === "item-missing-labels" ||
            spec.itemId === "item-unreadable-labels" ||
            spec.itemId === "item-sensitive-only"
          )
            continue;
          const res = await client.getResearchResult(spec.itemId);
          record(`readable ${spec.itemId} ${res.result.variant}`);
          if (scenario === "rejected") {
            const { review } = await client.getWorkReview(spec.itemId);
            if (spec.itemId === "item-old") {
              expect(review).toMatchObject({ variant: "unanswered" });
              expect(JSON.stringify(review)).not.toContain(SECRET);
              continue;
            }
            if (spec.itemId !== "item-good") continue;
            expect(review).toMatchObject({
              variant: "answered",
              answer: "ask_owner",
              reasons: [{ text: "One ticket follows orders from a source." }],
            });
          }
        }
      }
    } finally {
      httpChecked.resolve();
      await Promise.race([closed.promise, crashed.promise]);
    }
    return { events, errors: errors.join("") };
  } finally {
    output.mockRestore();
    jest.useRealTimers();
  }
}

interface RunOptions {
  readonly dataRoot?: string;
  readonly passes?: number;
  readonly checkHttp?: boolean;
  readonly clockOffsetMs?: number;
  readonly seedState?: string;
  readonly publishingDisabled?: boolean;
}

async function runScenario(scenario: string, options: RunOptions = {}) {
  const root = options.dataRoot ?? realpathSync(mkdtempSync(join(tmpdir(), "plan-tickets-")));
  if (!options.dataRoot) {
    chmodSync(root, 0o700);
    fixtureCleanups.push(() => rmSync(root, { recursive: true, force: true }));
  }
  const artifacts = join(root, "artifacts");
  mkdirSync(artifacts, { recursive: true, mode: 0o700 });
  chmodSync(artifacts, 0o700);

  const plugin = realpathSync(mkdtempSync(join(tmpdir(), "plan-plugin-")));
  fixtureCleanups.push(() => rmSync(plugin, { recursive: true, force: true }));
  mkdirSync(join(plugin, ".claude-plugin"));
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"tickets"}');
  writeFileSync(join(plugin, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');

  const dumpFile = join(plugin, "dump.json");
  const accountFile = join(plugin, "account.json");
  writeFileSync(accountFile, '{"emails":[]}');

  const { events, errors } = await exercisePlan(scenario, {
    PGHOST: "unused",
    FACTORY_ACCOUNT_FILE: accountFile,
    FACTORY_SECRETS_ROOT: "/unused",
    FACTORY_PROJECTS: PROJECT_ID,
    FACTORY_INSTANCE_ID: "instance",
    FACTORY_API_PORT: "0",
    FACTORY_CLAUDE_PROGRAM: "/unused",
    FACTORY_LINEAR_PLUGIN: plugin,
    FACTORY_DATA_ROOT: root,
    FACTORY_TRACKER_STATUS: JSON.stringify(
      options.publishingDisabled
        ? []
        : [{ projectId: PROJECT_ID, connectorInstanceId: CONNECTOR_ID, teamIds: [TEAM_ALLOWED] }],
    ),
    PLAN_SCENARIO: scenario,
    PLAN_STATE_DUMP: dumpFile,
    PLAN_PASSES: String(options.passes ?? 2),
    ...(options.checkHttp && { PLAN_CHECK_HTTP: "1" }),
    ...(options.clockOffsetMs !== undefined && { PLAN_CLOCK_OFFSET_MS: String(options.clockOffsetMs) }),
    ...(options.seedState !== undefined && { PLAN_SEED_STATE: options.seedState }),
  });
  const dump = existsSync(dumpFile)
    ? (JSON.parse(readFileSync(dumpFile, "utf8")) as {
        issues: StoredIssue[];
        relations: { issueId: string; relatedIssueId: string }[];
        seq: number;
        mutations: number;
        openedTeams: string[][];
        issueReads: string[];
        liveFactPasses: number[];
      })
    : undefined;
  const statusOf = (itemId: string) => {
    const file = join(root, "plans", PROJECT_ID, `${itemId}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  };
  return { root, dumpFile, events, stderr: errors, dump, statusOf };
}

describe("plan tickets", () => {
  afterEach(async () => {
    try {
      await closeFixtures();
    } finally {
      mock.restore();
      jest.useRealTimers();
    }
  });

  // Two full service runs with synced files normally take 0.8 s but can exceed 5 s on a slow shared runner.
  it("creates only the corrected plan's approved tickets and moves them to Todo after linking", async () => {
    const rejected = await runScenario("rejected", { checkHttp: true });
    expect(rejected.events).toContain("readable item-good report");
    expect(rejected.dump?.mutations).toBe(0);
    expect(rejected.statusOf("item-good")).toBeUndefined();

    const approved = await runScenario("passed", { dataRoot: rejected.root, seedState: rejected.dumpFile });
    expect(
      approved.dump?.issues
        .filter((issue) => issue.title.startsWith("Ticket "))
        .map(({ title, projectId, stateId }) => ({ title, projectId, stateId })),
    ).toEqual([
      { title: "Ticket read", projectId: LINEAR_PROJECT, stateId: "01-todo" },
      { title: "Ticket write", projectId: LINEAR_PROJECT, stateId: "01-todo" },
    ]);
    expect(approved.statusOf("item-good")).toMatchObject({
      state: "published",
      links: 1,
      ready: true,
      review: { state: "passed" },
    });
  }, 30_000);

  it("replaces a refused list with the newly approved report", async () => {
    const invalid = await runScenario("invalid-approved");
    expect(invalid.dump?.mutations).toBe(0);
    const refusal = invalid.statusOf("item-good");
    expect(refusal).toMatchObject({ state: "refused", reason: "invalid_ticket_list" });

    const approved = await runScenario("passed", { dataRoot: invalid.root, seedState: invalid.dumpFile });
    const status = approved.statusOf("item-good");
    expect(status).toMatchObject({ state: "published", ready: true });
    expect(status.review.digest).not.toBe(refusal.reportDigest);
    expect(approved.dump?.mutations).toBeGreaterThan(0);
  });

  it("records disabled publication for the current approved report", async () => {
    const { dump, statusOf } = await runScenario("passed", { publishingDisabled: true });
    expect(dump?.mutations).toBe(0);
    expect(statusOf("item-good")).toMatchObject({
      state: "refused",
      reason: "plan_publication_disabled",
      reportDigest: expect.stringMatching(/^sha256:/),
    });
  });

  it("creates no tickets when the review covers a different list", async () => {
    const { dump, statusOf } = await runScenario("wrong-digest");
    expect(dump?.mutations).toBe(0);
    expect(statusOf("item-good")).toBeUndefined();
  });

  it("skips plans without review, old plans, unpermitted teams and invalid lists", async () => {
    const { root, events, stderr, dump, statusOf } = await runScenario("main", { passes: 2, checkHttp: true });
    expect(dump?.mutations).toBe(0);
    expect(dump?.relations).toEqual([]);
    if ((statSync(join(root, "plans")).mode & 0o777) !== 0o700) expect.unreachable();
    if ((statSync(join(root, "plans", PROJECT_ID)).mode & 0o777) !== 0o700) expect.unreachable();
    expect(statusOf("item-good")).toBeUndefined();

    expect(statusOf("item-old")).toBe(undefined);
    expect(statusOf("item-no-perm")).toBe(undefined);
    expect(statusOf("item-other-research")).toBe(undefined);

    const noListStatus = statusOf("item-no-list");
    if (noListStatus?.state !== "refused") expect.unreachable();
    expect(noListStatus?.problems).toStrictEqual(["the findings have no json block"]);
    expect(stderr).toMatch(/item-no-list.*the findings have no json block/);

    if (!events.includes("readable item-no-list report")) expect.unreachable();
    if (!events.includes("readable item-good report")) expect.unreachable();
  });

  it("stops while team visibility or members are unknown, backs off with a growing pause, preserves half-published state, and finishes once known", async () => {
    for (const [scenario, expected] of [
      ["unknown-visibility", /visibility/i],
      ["unknown-members", /member/i],
    ] as const) {
      const { events, stderr, dump, statusOf } = await runScenario(scenario, { passes: 7, checkHttp: true });
      if (dump?.mutations !== 0) expect.unreachable();
      expect(dump?.liveFactPasses).toStrictEqual([1, 3, 7]);
      const status = statusOf("item-unknown");
      if (status?.state !== "stopped") expect.unreachable();
      expect(JSON.stringify(status)).toMatch(expected);
      expect(stderr).toMatch(expected);
      if (!events.includes("readable item-unknown report")) expect.unreachable();
    }

    const seedHalfPublished = () => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), "plan-unknown-recovery-")));
      chmodSync(root, 0o700);
      fixtureCleanups.push(() => rmSync(root, { recursive: true, force: true }));
      const projectPlans = join(root, "plans", PROJECT_ID);
      mkdirSync(projectPlans, { recursive: true, mode: 0o700 });
      writeFileSync(join(root, "plans", "since.json"), JSON.stringify({ since: new Date(BOOT_MS).toISOString() }), {
        mode: 0o600,
      });
      const marker = realLinear
        .linearAgentWorkSource({
          instanceId: CONNECTOR_ID,
          organization: ORG,
          allowedTeamIds: [TEAM_ALLOWED],
          agent: { executable: "/unused", pluginDir: "/unused", plugin: "tickets", server: "linear" },
          run: async () => ({ code: 1, stdout: "" }),
        })
        .render(
          { effectClass: "work_source_create_issue", targetRef: TEAM_ALLOWED },
          {
            kind: "create_issue",
            teamId: TEAM_ALLOWED,
            title: "Ticket read",
            description: linear.describeTicket(ticketEntry("read")),
            markerKey: `p${createHash("sha256").update("item-half").digest("hex").slice(0, 16)}.read`,
          },
          UNTRUSTED_ONLY,
        );
      if (!(marker.ok && marker.value.renderedFields.kind === "create_issue")) expect.unreachable();
      const seedFile = join(root, "seed.json");
      writeFileSync(
        seedFile,
        JSON.stringify({
          seq: 101,
          relations: [],
          issues: [
            {
              id: "15500000-0000-4000-8000-000000000101",
              identifier: "DOC-101",
              teamId: TEAM_ALLOWED,
              title: "Ticket read",
              description: marker.value.renderedFields.description,
              stateId: `${TEAM_ALLOWED.slice(-2)}-backlog`,
              archived: false,
            },
          ],
        }),
      );
      writeFileSync(
        join(projectPlans, "item-half.journal.json"),
        JSON.stringify({
          planId: "item-half",
          tickets: { read: "15500000-0000-4000-8000-000000000101", write: "intended" },
          attempts: {
            write: {
              token: "15500000-0000-4000-8000-000000000033",
              replayed: false,
              notSent: true,
              refusals: 1,
              searches: 0,
            },
          },
          texts: {},
        }),
        { mode: 0o600 },
      );
      const createdRead = [
        { key: "read", issueId: "15500000-0000-4000-8000-000000000101", identifier: "DOC-101", differs: [] },
      ];
      writeFileSync(
        join(projectPlans, "item-half.json"),
        JSON.stringify({ state: "stopped", reason: "timeout", created: createdRead }),
        { mode: 0o600 },
      );
      return { root, seedFile, createdRead };
    };

    // During a transient unknown-facts pass, nothing is created and a half-published plan keeps its created list and journal.
    const outage = seedHalfPublished();
    const duringOutage = await runScenario("unknown-recovery", {
      dataRoot: outage.root,
      passes: 1,
      clockOffsetMs: 5_000,
      seedState: outage.seedFile,
    });
    if (duringOutage.dump?.mutations !== 0) expect.unreachable();
    if (duringOutage.statusOf("item-fresh")?.state !== "stopped") expect.unreachable();
    expect(duringOutage.statusOf("item-half")?.created).toStrictEqual(outage.createdRead);
    expect(duringOutage.statusOf("item-half")).toMatchObject({
      publication: { total: 2, review: { state: "passed" }, wait: { action: "search" } },
    });

    // Across passes, pass 2 waits out the 2-minute pause and pass 3 publishes both the fresh and half-published plans.
    const recovery = seedHalfPublished();
    const recovered = await runScenario("unknown-recovery", {
      dataRoot: recovery.root,
      passes: 3,
      clockOffsetMs: 5_000,
      seedState: recovery.seedFile,
    });
    expect(recovered.dump?.liveFactPasses).toStrictEqual([1, 3]);
    if (recovered.statusOf("item-fresh")?.state !== "published") expect.unreachable();
    if (recovered.statusOf("item-fresh")?.links !== 1) expect.unreachable();
    if (recovered.statusOf("item-half")?.state !== "published") expect.unreachable();
    if (recovered.statusOf("item-half")?.links !== 1) expect.unreachable();
    if (recovered.dump?.relations.length !== 2) expect.unreachable();
  });

  it("ignores a passed review when both labels are set, refuses unknown labels, and publishes when only one label is set", async () => {
    const { events, stderr, dump, statusOf } = await runScenario("labels", { passes: 2, checkHttp: true });
    if (!dump) expect.unreachable();
    const created = dump.issues.filter((i) => i.id.startsWith("15500000-0000-4000-8000-0000000001"));
    expect(created.map((i) => i.title)).toStrictEqual(["Ticket only-u", "Ticket only-s"]);
    if (dump.mutations !== 4) expect.unreachable();
    // None of the refused plans even read its issue in the tracker.
    if (dump.issueReads.includes("id:15500000-0000-4000-8000-000000000021")) expect.unreachable();
    if (dump.issueReads.includes("id:15500000-0000-4000-8000-000000000022")) expect.unreachable();
    if (dump.issueReads.includes("id:15500000-0000-4000-8000-000000000025")) expect.unreachable();

    if (statusOf("item-both-labels")?.state !== "refused") expect.unreachable();
    expect(JSON.stringify(statusOf("item-both-labels"))).toMatch(/untrusted.*sensitive/i);
    if (statusOf("item-missing-labels")?.state !== "refused") expect.unreachable();
    if (statusOf("item-missing-labels")?.reason !== "labels_missing") expect.unreachable();
    expect(JSON.stringify(statusOf("item-missing-labels"))).toMatch(/label/i);
    if (statusOf("item-unreadable-labels")?.state !== "refused") expect.unreachable();
    if (statusOf("item-unreadable-labels")?.reason !== "labels_missing") expect.unreachable();
    expect(stderr).toMatch(/item-missing-labels.*labels_missing/);
    expect(stderr).toMatch(/item-unreadable-labels.*labels_missing/);

    if (statusOf("item-untrusted-only")?.state !== "published") expect.unreachable();
    if (statusOf("item-sensitive-only")?.state !== "published") expect.unreachable();
    if (!events.includes("readable item-both-labels report")) expect.unreachable();
    if (!events.includes("readable item-untrusted-only report")) expect.unreachable();
  });

  it("scopes the publisher to the plan's own permitted team, reads the plan ticket by stable ID, and checks both ends of every link", async () => {
    for (const scenario of ["team-and-links", "link-blocked-moved"] as const) {
      const { dump, statusOf } = await runScenario(scenario, { passes: 1 });
      if (!dump) expect.unreachable();
      // Every publisher opened for plan creation was scoped strictly to TEAM_ALLOWED, never TEAM_READ_ONLY.
      const publisherScopes = dump.openedTeams.filter((teams) => teams.length === 1);
      if (!(publisherScopes.length >= 1)) expect.unreachable();
      if (!publisherScopes.every((teams) => teams[0] === TEAM_ALLOWED)) expect.unreachable();
      // Only stable IDs were queried, never keys such as DOC-31 or DOC-32.
      if (!dump.issueReads.every((read) => read.startsWith("id:"))) expect.unreachable();
      // No blocking relation was created after either end moved to TEAM_READ_ONLY.
      expect(dump.relations).toStrictEqual([]);
      expect(statusOf("item-link-guard")?.state).not.toBe("published");
    }
  });

  it("scans decoded ticket texts for secrets and never logs unchecked problem text", async () => {
    const { stderr, dump, statusOf } = await runScenario("secrets", { passes: 1 });
    if (dump?.mutations !== 0) expect.unreachable();
    if (statusOf("item-escaped-secret")?.state !== "refused") expect.unreachable();
    if (statusOf("item-escaped-secret")?.reason !== "quarantined") expect.unreachable();
    if (statusOf("item-secret-in-problem")?.state !== "refused") expect.unreachable();
    if (statusOf("item-secret-in-problem")?.reason !== "quarantined") expect.unreachable();
    if (stderr.includes(SECRET)) expect.unreachable();
    if (JSON.stringify(statusOf("item-secret-in-problem")).includes(SECRET)) expect.unreachable();
  });

  it("replays with the built-in Linear settings and finishes publication", async () => {
    const { dump, statusOf } = await runScenario("retry-generated-id", { passes: 16 });
    expect(statusOf("item-retry")).toMatchObject({ state: "published" });
    expect(dump?.issues.filter((issue) => issue.title === "Ticket read")).toHaveLength(1);
    expect(dump?.issues.filter((issue) => issue.title === "Ticket write")).toHaveLength(1);
  });

  it("replays with the same tracker ID when complete searches miss a created ticket", async () => {
    const { dump, statusOf } = await runScenario("retry-pinned-id", { passes: 16 });
    expect(statusOf("item-retry")).toMatchObject({ state: "published" });
    expect(dump?.issues.filter((issue) => issue.title === "Ticket read")).toHaveLength(1);
    expect(dump?.issues.filter((issue) => issue.title === "Ticket write")).toHaveLength(1);
  });

  it("retries a certain failure and consumes an owner confirmation before dispatch across a crash", async () => {
    // 1. Certain failures (rate_limited on pass 1 and pass 2) give retry permission back so pass 3 finishes cleanly.
    const recovered = await runScenario("retry-certain-fail", { passes: 4 });
    if (recovered.statusOf("item-retry")?.state !== "published") expect.unreachable();
    expect(
      recovered.dump?.issues.filter((i) => i.id.startsWith("15500000-0000-4000-8000-0000000001")).map((i) => i.title),
    ).toStrictEqual(["Ticket read", "Ticket write"]);

    // 2. If retry permission was on disk, and the process crashes right after createIssue sends the write,
    //    a restart while Linear search lags must NOT create the ticket a second time.
    const root = realpathSync(mkdtempSync(join(tmpdir(), "plan-crash-")));
    chmodSync(root, 0o700);
    fixtureCleanups.push(() => rmSync(root, { recursive: true, force: true }));
    const projectPlans = join(root, "plans", PROJECT_ID);
    mkdirSync(projectPlans, { recursive: true, mode: 0o700 });
    writeFileSync(join(root, "plans", "since.json"), JSON.stringify({ since: new Date(BOOT_MS).toISOString() }), {
      mode: 0o600,
    });
    const token = "15500000-0000-4000-8000-000000000033";
    writeFileSync(
      join(projectPlans, "item-retry.journal.json"),
      JSON.stringify({
        planId: "item-retry",
        tickets: { write: "intended" },
        attempts: { write: { token, replayed: true, notSent: false, refusals: 0, searches: 0 } },
      }),
      { mode: 0o600 },
    );
    writeFileSync(
      join(projectPlans, "item-retry.json"),
      JSON.stringify({
        state: "stopped",
        created: [],
        publication: {
          key: "write",
          total: 2,
          review: { state: "passed", digest: "a".repeat(64) },
          wait: { action: "confirm_absent", attempt: token },
        },
      }),
      {
        mode: 0o600,
      },
    );

    const { confirmPlanTicketAbsent, planProgress } = await import("../src/bindings/plan-tickets.ts");
    expect((await planProgress(root, PROJECT_ID, "item-retry"))?.waitsFor?.reason).toBe("0:2:confirm_absent:write");
    await expect(confirmPlanTicketAbsent(root, PROJECT_ID, "item-retry", "read")).rejects.toThrow();
    await confirmPlanTicketAbsent(root, PROJECT_ID, "item-retry", "write");
    const crashed = await runScenario("retry-crash-lag", { dataRoot: root, passes: 1, clockOffsetMs: 5_000 });
    if (crashed.dump?.mutations !== 2) expect.unreachable(); // Created `read` and `write` once, then exited before publishPlan returned.

    const restarted = await runScenario("retry-after-crash", {
      dataRoot: root,
      passes: 1,
      clockOffsetMs: 10_000,
      seedState: crashed.dumpFile,
    });
    // Search lags and the saved confirmation belongs to the attempt before the crash.
    if (restarted.dump?.mutations !== 0) expect.unreachable();
    if (restarted.dump?.issues.filter((i) => i.title === "Ticket write").length !== 1) expect.unreachable();
  });

  it("records tickets whose text changed or whose first text is unknown in the plan status when resuming", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "plan-changed-")));
    chmodSync(root, 0o700);
    fixtureCleanups.push(() => rmSync(root, { recursive: true, force: true }));
    const seedFile = join(root, "seed.json");
    // Pre-existing `Ticket read` with the plan's marker, an edited title, and no `first` text recorded in any journal.
    const marker = realLinear
      .linearAgentWorkSource({
        instanceId: CONNECTOR_ID,
        organization: ORG,
        allowedTeamIds: [TEAM_ALLOWED],
        agent: { executable: "/unused", pluginDir: "/unused", plugin: "tickets", server: "linear" },
        run: async () => ({ code: 1, stdout: "" }),
      })
      .render(
        { effectClass: "work_source_create_issue", targetRef: TEAM_ALLOWED },
        {
          kind: "create_issue",
          teamId: TEAM_ALLOWED,
          title: "Ticket read",
          description: linear.describeTicket(ticketEntry("read")),
          markerKey: `p${createHash("sha256").update("item-retry").digest("hex").slice(0, 16)}.read`,
        },
        UNTRUSTED_ONLY,
      );
    if (!(marker.ok && marker.value.renderedFields.kind === "create_issue")) expect.unreachable();
    const markerLine = marker.value.renderedFields.description.slice(
      marker.value.renderedFields.description.lastIndexOf("\n\n"),
    );
    writeFileSync(
      seedFile,
      JSON.stringify({
        seq: 101,
        relations: [],
        issues: [
          {
            id: "15500000-0000-4000-8000-000000000101",
            identifier: "DOC-101",
            teamId: TEAM_ALLOWED,
            title: "Edited title for read",
            description: `${linear.describeTicket(ticketEntry("read"))}${markerLine}`,
            stateId: `${TEAM_ALLOWED.slice(-2)}-backlog`,
            archived: false,
          },
        ],
      }),
    );
    const { dump, statusOf } = await runScenario("changed-ticket-resume", {
      dataRoot: root,
      passes: 1,
      seedState: seedFile,
    });
    if (!dump) expect.unreachable();
    const status = statusOf("item-retry");
    if (status?.state !== "published") expect.unreachable();
    expect(status?.changed).toStrictEqual([{ key: "read", identifier: "DOC-101", differs: ["title"] }]);
    expect(status?.moved).toEqual(["write"]);
    expect(dump.issues.find((issue) => issue.identifier === "DOC-101")?.stateId).toBe("01-backlog");

    // If a marker is copied onto another ticket than the journal recorded, the pass refuses before changing anything.
    const conflictRoot = realpathSync(mkdtempSync(join(tmpdir(), "plan-conflict-")));
    chmodSync(conflictRoot, 0o700);
    fixtureCleanups.push(() => rmSync(conflictRoot, { recursive: true, force: true }));
    const conflictPlans = join(conflictRoot, "plans", PROJECT_ID);
    mkdirSync(conflictPlans, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(conflictPlans, "item-retry.journal.json"),
      JSON.stringify({
        planId: "item-retry",
        tickets: { read: "15500000-0000-4000-8000-000000000999" },
        texts: {},
      }),
      { mode: 0o600 },
    );
    const conflicted = await runScenario("changed-ticket-resume", {
      dataRoot: conflictRoot,
      passes: 1,
      seedState: seedFile,
    });
    if (conflicted.dump?.mutations !== 0) expect.unreachable();
    expect(conflicted.dump?.relations).toStrictEqual([]);
    if (conflicted.statusOf("item-retry")?.state !== "stopped") expect.unreachable();
    if (conflicted.statusOf("item-retry")?.key !== "read") expect.unreachable();
  });

  it("hides a plan's decided-direction artifact from result reads and declines direction commands while exposing real forks", async () => {
    mock.module("@acharapakha/factory-platform-db", () => realDatabase);
    const store = new ItemStartStore(PROJECT_ID);
    const { context, owner, actor, db } = await store.open({ verifiedOwnerChannel: true });
    const files = new Map<string, Uint8Array>();
    const bindings = new Map(
      resultBindings(
        db,
        {
          get: async (projectId, hash) => {
            const bytes = files.get(hash);
            return bytes ? ok(bytes) : { ok: false, error: { kind: "not_found", projectId, digest: hash } };
          },
        },
        "test",
      ),
    );
    const ownerCaller = principal("owner");
    const clear = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const sourceRevision = "a".repeat(40);
    const itemId = asItemId("item-decided-plan");

    const started = await realDatabase.submitIntake(
      owner,
      {
        commandId: "start-decided",
        operationName: "SubmitIntake",
        target: "EX-10",
        originalSchemaId: "urn:factory:work:SubmitIntake:1",
        causation: { variant: "root", correlationId: "start-decided" },
        servingBuild: "test",
        preconditions: {},
        payload: {},
      },
      {
        connectorInstanceId: CONNECTOR_ID,
        sourceObjectId: "issue-decided",
        ticket: { identifier: "EX-10", title: "Plan: Duration flags", objective: { text: "Plan.", labels: clear } },
        workType: "research",
      },
      () => ({ ok: true, value: { itemId } }),
      () => expect.unreachable(),
    );
    if (!started.resultingRef) expect.unreachable();
    await realDatabase.recordAdmission(context, started.resultingRef.provenanceRef, {
      variant: "admitted",
      repository: "repo",
      baseRevision: sourceRevision,
    });
    await realDatabase.recordItemTransition(
      context,
      {
        projectId: PROJECT_ID,
        itemId,
        workflowId: `wi/${itemId}`,
        effectSeq: 1,
        expectedRevision: 0,
        fromState: "received",
        toState: "running",
        enteredStage: { stageId: "brief", traversalId: "trv-decided" },
        causation: { variant: "root", correlationId: "corr-decided" },
      },
      { workType: "research" },
      {
        eventId: "ev-decided-1",
        contexts: [{ kind: "item", id: itemId }],
        labels: clear,
        provenance: {
          provenanceId: "ev-decided-1",
          sourceKind: "factory_control",
          producer: actor,
          parentRefs: [],
          observedAt: "2026-12-30T08:00:00.000Z",
          labels: clear,
        },
        servingBuild: "test",
        causation: { variant: "root", correlationId: "corr-decided" },
      },
    );

    const decidedArtifact = {
      kind: "direction" as const,
      projectId: PROJECT_ID,
      itemId,
      traversalId: "trv-decided",
      runId: asRunId("run-decided"),
      sourceRevision,
      body: {
        summary: "The ticket already fixes the duration syntax.",
        direction: "Extend the existing parser.",
        reason: "The ticket specifies 90s and 5m.",
      },
    };
    const decidedBytes = Buffer.from(canonicalJson(decidedArtifact));
    const decidedDigest = digestBytes(decidedBytes);
    files.set(decidedDigest, decidedBytes);
    store.sealResearch({
      itemId,
      traversalId: "trv-decided",
      runId: "run-decided",
      artifactId: "checkpoint-decided",
      resultDigest: decidedDigest,
      mediaKind: "research_direction",
    });

    const getResearchResult = bindings.get("GetResearchResult");
    const getLegacyResult = bindings.get("GetResult");
    const submitDirectionBinding = bindings.get("SubmitDirection");
    if (!getResearchResult || !getLegacyResult || !submitDirectionBinding) expect.unreachable();

    expect(
      await getResearchResult(
        ownerCaller,
        undefined,
        { projectId: PROJECT_ID, id: itemId },
        undefined,
        undefined,
        async () => true,
      ),
    ).toStrictEqual({
      projectId: PROJECT_ID,
      itemId,
      result: { variant: "none" },
    });
    expect(
      await getLegacyResult(
        ownerCaller,
        undefined,
        { projectId: PROJECT_ID, id: itemId },
        undefined,
        undefined,
        async () => true,
      ),
    ).toStrictEqual({
      projectId: PROJECT_ID,
      itemId,
      result: { variant: "none" },
    });
    const declined = await submitDirectionBinding(
      ownerCaller,
      {
        commandId: "11111111-1111-4111-8111-222222222222",
        schemaId: "urn:factory:work:SubmitDirection:1",
        expectedRevision: "1",
        payload: { traversalId: "trv-decided", resultDigest: decidedDigest, choice: "decline" },
      },
      { projectId: PROJECT_ID, id: itemId },
      undefined,
      async () => {},
      async () => true,
    );
    expect(declined).toMatchObject({ disposition: "declined", decline: { code: "stale_revision" } });

    // A fork brief on the same route remains readable with expectedRevision and accepts a choice.
    const forkArtifact = {
      kind: "brief" as const,
      projectId: PROJECT_ID,
      itemId,
      traversalId: "trv-decided",
      runId: asRunId("run-fork"),
      sourceRevision,
      body: {
        summary: "Two incompatible storage layouts fit.",
        questions: ["Which storage layout should later work build on?"],
        directions: ["Per-item files.", "SQLite table."],
      },
    };
    const forkBytes = Buffer.from(canonicalJson(forkArtifact));
    const forkDigest = digestBytes(forkBytes);
    files.set(forkDigest, forkBytes);
    store.sealResearch({
      itemId,
      traversalId: "trv-decided",
      runId: "run-fork",
      artifactId: "checkpoint-fork",
      resultDigest: forkDigest,
      mediaKind: "research_brief",
    });
    expect(
      await getResearchResult(
        ownerCaller,
        undefined,
        { projectId: PROJECT_ID, id: itemId },
        undefined,
        undefined,
        async () => true,
      ),
    ).toMatchObject({
      projectId: PROJECT_ID,
      itemId,
      result: { variant: "brief", resultDigest: forkDigest, expectedRevision: "1", brief: forkArtifact },
    });
  });
});
