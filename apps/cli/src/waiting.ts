import { ApiError, type CallOptions } from "@acharapakha/factory-contracts/sdk";
import {
  commandLine,
  notMoving,
  notMovingLine,
  PROGRAM,
  quoted,
  readRoundRetry,
  statusSentence,
} from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import { criticalOf } from "./critical.ts";
import type { Outcome, Verb } from "./index.ts";
import { cancelCommand, summary } from "./status-text.ts";
import { lookUntil, MAX_WAIT_SECONDS, waitSeconds } from "./wait.ts";

interface Scope {
  readonly client: Client;
  readonly operations: readonly string[];
}

async function openRequests({ client, operations }: Scope, project: string | undefined, call: CallOptions) {
  const { entries, next } = await client.getInbox({ state: "open", limit: 100 }, call);
  const views = entries.flatMap(({ thread, createdAt, body: { value } }) =>
    value.variant === "inline" && value.data.variant === "approval" && value.data.view.state === "pending"
      ? [{ view: value.data.view, itemId: thread?.itemId, createdAt }]
      : [],
  );
  const found = await Promise.all(
    views.map(async ({ view, itemId, createdAt }) => {
      const id = view.scope.approvalId;
      const mark = operations.includes("GetApprovalMark")
        ? await client.getApprovalMark(id, call).catch((error: unknown) => {
            if (error instanceof ApiError && error.problem.code !== "unauthenticated") return null;
            throw error;
          })
        : null;
      return {
        approvalId: id,
        itemId,
        createdAt,
        title: view.title,
        would: view.consequences.approve,
        critical: criticalOf(view, mark).state,
        ownerDecides: [commandLine(project, "approve", id), commandLine(project, "reject", id, '"<reason>"')],
      };
    }),
  );
  return { found, more: next !== undefined };
}

type Row = Awaited<ReturnType<Client["listWork"]>>["items"][number];

async function allWork({ client }: Scope, call: CallOptions) {
  // Later pages can contain ended work that still needs attention.
  const rows: Row[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.listWork({ limit: 100, ...(cursor && { cursor }) }, call);
    rows.push(...page.items);
    cursor = page.next;
  } while (cursor);
  return rows;
}

async function openQuestions({ client }: Scope, rows: readonly Row[], call: CallOptions) {
  const working = rows.filter(({ status: { status } }) => status === "running" || status === "paused");
  const found = await Promise.all(
    working.map(async ({ ticket, status: { itemId } }) => {
      const { entries, runId } = await client.getWriterConversation(itemId, call);
      return entries.flatMap((entry) =>
        entry.variant === "question" && entry.state === "open" && entry.runId === runId
          ? [
              {
                questionId: entry.id,
                itemId,
                ticket: ticket.key,
                text: entry.text,
                options: entry.options,
                waitUntil: entry.waitUntil,
              },
            ]
          : [],
      );
    }),
  );
  return { found: found.flat(), more: false };
}

/** Work that `status` offers an action for. */
function stoppedWork(
  rows: readonly Row[],
  asking: ReadonlySet<string>,
  questionsChecked: boolean,
  project: string | undefined,
) {
  const clock = Date.now();
  // Unset when nobody could look for a question, so that `next` says so.
  const openQuestion = questionsChecked ? false : undefined;
  const found = rows.flatMap(({ ticket, status: work, reason, progress }) => {
    const { itemId } = work;
    if (asking.has(itemId)) return [];
    const { now, next, action } = summary({ work, reason, progress, openApprovals: null, openQuestion }, clock);
    if (!action) return [];
    const cancel = action === "cancel" ? cancelCommand({ work, reason, progress }, action, project) : undefined;
    return [{ itemId, ticket: ticket.key, now, next, ...(cancel && { cancel }) }];
  });
  return { found, more: false };
}

async function openSteps({ client }: Scope, call: CallOptions) {
  const { items, nextCursor } = await client.listHumanSteps({ state: "open" }, call);
  return {
    found: items.map(({ stepId, goal, state, createdAt }) => ({ stepId, goal, state, createdAt })),
    more: nextCursor !== undefined,
  };
}

function nothingWaits(data: object): boolean {
  const { approvals, questions, steps, stopped, retries, stalled, unknown } = data as Record<
    "approvals" | "questions" | "steps" | "stopped" | "retries" | "stalled" | "unknown",
    readonly unknown[]
  >;
  return [approvals, questions, steps, stopped, retries ?? [], stalled ?? [], unknown].every(
    (list) => list.length === 0,
  );
}

/** Everything that waits for the owner. What this login can't read is named, so that silence never looks like "nothing". */
export function waitingVerb(commands: ReturnType<typeof createCommands>): Verb {
  function look(project: string | undefined): Promise<Outcome> {
    return commands.read(project, [], async (scope, call) => {
      const unknown: string[] = [];
      async function part<T>(
        name: string,
        needs: readonly string[],
        read: () => Promise<{ found: T[]; more: boolean }>,
      ) {
        const none = { found: [], more: false };
        if (!needs.every((operation) => scope.operations.includes(operation))) {
          unknown.push(name);
          return none;
        }
        return read().catch((error: unknown) => {
          if (!(error instanceof ApiError) || error.problem.code === "unauthenticated") throw error;
          unknown.push(name);
          return none;
        });
      }
      // One read of the work for each look, for the questions and for what is stopped.
      let pages: Promise<Row[]> | undefined;
      let openOmitted = false;
      const work = () => {
        pages ??= allWork(scope, {
          ...call,
          onWorkListOpenCount: (shown, total) => {
            openOmitted ||= total > shown;
          },
        });
        return pages;
      };
      const asked = part("questions", ["ListWork", "GetWriterConversation"], async () =>
        openQuestions(scope, await work(), call),
      );
      const requests = part("approvals", ["GetInbox"], () => openRequests(scope, project, call));
      const [approvals, questions, steps, workRows] = await Promise.all([
        requests,
        asked,
        part("steps", ["ListHumanSteps"], () => openSteps(scope, call)),
        part("stopped", ["ListWork"], async () => ({ found: await work(), more: false })),
      ]);
      const asking = new Set(questions.found.map(({ itemId }) => itemId));
      const stopped = stoppedWork(workRows.found, asking, !unknown.includes("questions"), project);
      const awaitingApproval = new Set(approvals.found.map(({ itemId }) => itemId));
      const clock = Date.now();
      const retries = [];
      const stalled = [];
      for (const { ticket, status: work, reason, progress } of workRows.found) {
        const { itemId } = work;
        const facts = {
          work,
          reason,
          progress,
          openApprovals: awaitingApproval.has(itemId) ? 1 : null,
          openQuestion: asking.has(itemId),
        };
        const retry =
          work.status === "running" ? readRoundRetry(reason) : work.status === "received" && reason.endReason;
        if (progress.waitsFor?.kind === "plan_publication") {
          const { now, next, action } = statusSentence(facts, clock);
          if (!action && work.status === "running") retries.push({ itemId, ticket: ticket.key, now, next });
        } else if (
          retry ||
          progress.waitsFor?.kind === "workflow_missing" ||
          (progress.waitsFor?.kind === "standstill" &&
            (progress.waitsFor.reason === "answer" || progress.waitsFor.reason === "restart"))
        ) {
          const { now, next } = statusSentence(facts, clock);
          retries.push({ itemId, ticket: ticket.key, now, next });
        } else {
          const entry = notMoving(facts, clock);
          if (entry) stalled.push({ itemId, ticket: ticket.key, ...entry });
        }
      }
      const more = approvals.more || questions.more || steps.more || openOmitted;
      const lines = [
        ...approvals.found.flatMap(({ approvalId, itemId, title, critical, ownerDecides }) => [
          `Approval ${approvalId}${itemId ? ` of ${itemId}` : ""}: ${quoted(title)}. Critical: ${critical}`,
          ...ownerDecides.map((line) => `  ${line}`),
        ]),
        ...questions.found.flatMap(({ itemId, questionId, text, options, waitUntil }) => [
          `Question of the agent on ${itemId}, until ${waitUntil}: ${quoted(text)}`,
          ...options.map((option, index) => `  ${index + 1}  ${quoted(option)}`),
          ...(scope.operations.includes("AnswerAsk")
            ? [`  ${commandLine(project, "answer", itemId, questionId)}`]
            : []),
        ]),
        ...steps.found.map(({ stepId, goal }) => `Step ${stepId}: ${quoted(goal)}`),
        ...retries.flatMap(({ itemId, ticket, now, next }) => [`${ticket} (${itemId}): ${now}`, `  Next: ${next}`]),
        ...stalled.map((row) => `${row.ticket} (${row.itemId}). ${notMovingLine(row, clock)}`),
        ...stopped.found.flatMap(({ itemId, ticket, now, next, cancel }) => [
          `Stopped ${ticket} (${itemId}): ${now}`,
          `  Next: ${next}`,
          `  See what to do: ${commandLine(project, "status", itemId)}`,
          ...(cancel ? [`  Request cancellation: ${cancel}`] : []),
        ]),
      ];
      const end = [
        ...(unknown.length ? [`Unknown, because it can't be read: ${unknown.sort().join(", ")}.`] : []),
        ...(more ? ["There may be more than is shown."] : []),
      ];
      return {
        status: "ok",
        data: {
          approvals: approvals.found,
          questions: questions.found,
          steps: steps.found,
          stopped: stopped.found,
          ...(retries.length > 0 && { retries }),
          ...(stalled.length > 0 && { stalled }),
          unknown,
          more,
        },
        text: [...lines, ...end].join("\n") || "Nothing waits for the owner.",
      };
    });
  }

  return {
    name: "waiting",
    summary:
      "Show what waits for the owner: approvals, questions of an agent, steps only a person can do and stopped work.",
    usage: "[--wait <seconds>] [--json]",
    options: { wait: { type: "string" } },
    async run({ args, options: { wait }, project }) {
      const seconds = waitSeconds(wait);
      if (args.length || (wait !== undefined && seconds === undefined))
        return { status: "usage", message: `use ${PROGRAM} waiting [--wait <1 to ${MAX_WAIT_SECONDS} seconds>]` };
      return seconds === undefined
        ? look(project)
        : lookUntil(() => look(project), seconds, nothingWaits, commands.clock);
    },
  };
}
