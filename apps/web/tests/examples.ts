// Small synthetic board, approval, usage and queue examples for ScenarioSource tests.

import type {
  ApprovalDetail,
  Board,
  Clock,
  ItemUsage,
  OpenApproval,
  TicketQueue,
  TimerHandle,
} from "../src/page/client.ts";

export const BASE_NOW = Date.parse("2030-01-01T10:00:00Z");
export const DIGEST_A = `sha256:${"a".repeat(64)}`;
export const DIGEST_B = `sha256:${"b".repeat(64)}`;
const DIFF_DIGEST_A = `sha256:${"1".repeat(64)}`;
const DIFF_DIGEST_B = `sha256:${"2".repeat(64)}`;
const COMMIT_A = `${"0123456789abcdef".repeat(2)}01234567`;
const COMMIT_B = `${"fedcba9876543210".repeat(2)}fedcba98`;

const atOffset = (minutesAgo: number) => new Date(BASE_NOW - minutesAgo * 60_000).toISOString();

type Row = Board["items"][number];

function itemRow(
  id: string,
  ticketKey: string,
  title: string | undefined,
  status: Row["status"]["status"],
  extra: {
    readonly revision?: string;
    readonly stageId?: string;
    readonly phase?: string;
    readonly endReason?: string;
    readonly minutesAgo?: number;
  } = {},
): Row {
  const { revision = "1", stageId, phase, endReason, minutesAgo = 5 } = extra;
  const common = {
    projectId: "proj-1" as Row["status"]["projectId"],
    itemId: id as Row["status"]["itemId"],
  };
  const run = phase ? { assignmentId: "task-1", state: "unknown", run: { runId: `run-${id}`, phase } } : undefined;
  return {
    ticket: {
      key: ticketKey,
      ...(title !== undefined && { title }),
      labels: { untrusted: true, sensitive: false, uSources: ["ticket-1"], sSources: [] },
    },
    startedAt: atOffset(minutesAgo + 25),
    status: {
      ...common,
      ...(status !== "unknown" && { revision }),
      status,
      lastTransitionAt: atOffset(minutesAgo),
      ...(stageId !== undefined && { stage: { stageId, traversalSeq: 1, state: "unknown" } }),
      tasks: run ? { variant: "known", items: [run], omitted: 0 } : { variant: "unknown" },
      openSteers: { variant: "known", items: [], omitted: 0 },
      spend: { variant: "unknown" },
    } as unknown as Row["status"],
    reason: {
      ...common,
      ...(endReason !== undefined && { endReason }),
    },
    progress: {
      ...common,
      pullRequest: { variant: "none" },
    },
  };
}

export function openApproval(overrides: Partial<OpenApproval> = {}): OpenApproval {
  return {
    approvalId: "appr-2",
    itemId: "item-2",
    title: "Merge the change for EX-2 into main",
    createdAt: atOffset(15),
    critical: {
      state: "critical",
      hits: [
        {
          rule: "stored_data",
          reason: "A revert does not bring the data back.",
          subjects: ["db/2.sql"],
          subjectCount: 1,
        },
      ],
    },
    scopeDigest: DIGEST_A,
    decidable: true,
    ...overrides,
  };
}

export function sampleBoard(
  overrides: {
    readonly asOf?: string;
    readonly revision2?: string;
    readonly approvals?: readonly OpenApproval[] | null;
    readonly allApprovals?: boolean;
  } = {},
): Board {
  return {
    projectId: "proj-1",
    asOf: overrides.asOf ?? atOffset(0),
    items: [
      itemRow("item-1", "EX-1", "Keep export fast", "running", { stageId: "implement", phase: "in_turn" }),
      itemRow("item-2", "EX-2", "Drop the old audit columns", "running", {
        stageId: "ship",
        revision: overrides.revision2 ?? "1",
        minutesAgo: 20,
      }),
      itemRow("item-3", "EX-3", undefined, "unknown", { minutesAgo: 30 }),
      itemRow("item-4", "EX-4", "Fix welcome mail", "closed", { minutesAgo: 2 }),
    ],
    older: false,
    approvals: overrides.approvals === undefined ? [openApproval()] : overrides.approvals,
    allApprovals: overrides.allApprovals ?? true,
  };
}

export function sampleApprovalDetail(overrides: Partial<ApprovalDetail> = {}): ApprovalDetail {
  const scopeDigest = overrides.scopeDigest ?? DIGEST_A;
  const replaced = scopeDigest === DIGEST_B;
  return {
    approvalId: "appr-2",
    scopeDigest,
    pending: true,
    title: "Merge the change for EX-2 into main",
    decidable: true,
    would: [
      "push a change and merge it. First what the change says about itself, then what would be done.",
      'Pull request title: "Drop the old audit columns"',
      "Files changed: 1",
      '  modified "db/2.sql" +1 -1',
      "No second agent checked this change. Only you and the repository's checks stand before the merge.",
    ],
    untrusted: true,
    critical: openApproval().critical,
    steps: [
      {
        id: "step-1",
        action: "merge",
        target: "github example-org/example-repo",
        commit: replaced ? COMMIT_B : COMMIT_A,
        conditions: "{}",
      },
    ],
    evidence: [{ name: "diff: diff-1", digest: replaced ? DIFF_DIGEST_B : DIFF_DIGEST_A }],
    change: {
      state: "shown",
      commit: replaced ? COMMIT_B : COMMIT_A,
      digest: replaced ? DIFF_DIGEST_B : DIFF_DIGEST_A,
      byteCount: 72,
      fileCount: 1,
      lines: replaced
        ? ["diff --git a/db/2.sql b/db/2.sql", "@@ -1 +1 @@", "-select 1;", "+drop table invoices;"]
        : ["diff --git a/db/2.sql b/db/2.sql", "@@ -1 +1 @@", "-select 1;", "+drop table audit_old;"],
      leftOut: 0,
      writtenOut: 0,
      binaryFiles: 0,
    },
    ...overrides,
  };
}

export const sampleUsage: ItemUsage = {
  quantitiesByUnit: [
    { unit: "agent_seconds", quantity: 840 },
    { unit: "turns", quantity: 3 },
    { unit: "turns_without_tokens", quantity: 0 },
    { unit: "new_input_tokens", quantity: 12_300 },
    { unit: "cached_input_tokens", quantity: 812_000 },
    { unit: "output_tokens", quantity: 5_400 },
  ],
};

export function sampleQueue(
  options: { readonly asking?: boolean; readonly at?: string; readonly refreshFrom?: string } = {},
): TicketQueue {
  return {
    projectId: "proj-1" as TicketQueue["projectId"],
    source: "linear",
    asking: options.asking ?? false,
    ...(options.refreshFrom !== undefined && { refreshFrom: options.refreshFrom }),
    answer: {
      at: options.at ?? atOffset(3),
      list: {
        complete: true,
        backlog: { count: 4, complete: true },
        tickets: [
          {
            key: "EX-31",
            title: "Let a person leave a project",
            url: "https://linear.app/example/issue/EX-31/leave",
            state: "unstarted",
            priority: "urgent",
            createdAt: atOffset(180),
            ready: true,
            dependsOn: [],
          },
          {
            key: "EX-33",
            title: "Send the invoice as a file",
            url: "https://linear.app/example/issue/EX-33/invoice",
            state: "unstarted",
            priority: "high",
            createdAt: atOffset(120),
            ready: false,
            dependsOn: [{ key: "EX-31", state: "open" }],
          },
        ],
      },
    },
  };
}

export interface FakeClock extends Clock {
  /** Moves time forward and fires every due timer in chronological order, flushing microtasks between them. */
  tick(ms: number): Promise<void>;
  /** Sets the clock without firing timers, simulating a sleeping tab. */
  jump(ms: number): void;
  readonly pendingCount: number;
}

/** Deterministic clock for pure-Node controller tests. */
export function fakeClock(startMs = BASE_NOW): FakeClock {
  let current = startMs;
  let nextId = 1;
  const timers = new Map<number, { readonly at: number; readonly fn: () => void }>();

  const flush = async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  };

  return {
    now: () => current,
    setTimeout(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: current + Math.max(0, ms), fn });
      return id as unknown as TimerHandle;
    },
    clearTimeout(handle) {
      timers.delete(handle as unknown as number);
    },
    jump(ms) {
      current += ms;
    },
    async tick(ms) {
      const target = current + ms;
      await flush();
      while (true) {
        let earliestId: number | undefined;
        let earliestAt = Infinity;
        for (const [id, entry] of timers) {
          if (entry.at <= target && entry.at < earliestAt) {
            earliestAt = entry.at;
            earliestId = id;
          }
        }
        if (earliestId === undefined) break;
        const entry = timers.get(earliestId);
        timers.delete(earliestId);
        current = earliestAt;
        entry?.fn();
        await flush();
      }
      current = target;
      await flush();
    },
    get pendingCount() {
      return timers.size;
    },
  };
}
