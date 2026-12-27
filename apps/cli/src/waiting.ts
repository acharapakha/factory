import { ApiError, type CallOptions } from "@acharapakha/factory-contracts/sdk";
import { commandLine, PROGRAM, quoted } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import { criticalOf } from "./critical.ts";
import type { Outcome, Verb } from "./index.ts";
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

async function openQuestions({ client }: Scope, call: CallOptions) {
  // Starts are newest first. Even a page of ended items can have an older writer behind it.
  const working = [];
  let cursor: string | undefined;
  do {
    const page = await client.listWork({ limit: 100, ...(cursor && { cursor }) }, call);
    working.push(...page.items.filter(({ status: { status } }) => status === "running" || status === "paused"));
    cursor = page.next;
  } while (cursor);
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

async function openSteps({ client }: Scope, call: CallOptions) {
  const { items, nextCursor } = await client.listHumanSteps({ state: "open" }, call);
  return {
    found: items.map(({ stepId, goal, state, createdAt }) => ({ stepId, goal, state, createdAt })),
    more: nextCursor !== undefined,
  };
}

function nothingWaits(data: object): boolean {
  const { approvals, questions, steps, unknown } = data as Record<
    "approvals" | "questions" | "steps" | "unknown",
    readonly unknown[]
  >;
  return [approvals, questions, steps, unknown].every((list) => list.length === 0);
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
      const [approvals, questions, steps] = await Promise.all([
        part("approvals", ["GetInbox"], () => openRequests(scope, project, call)),
        part("questions", ["ListWork", "GetWriterConversation"], () => openQuestions(scope, call)),
        part("steps", ["ListHumanSteps"], () => openSteps(scope, call)),
      ]);
      const more = approvals.more || questions.more || steps.more;
      const lines = [
        ...approvals.found.flatMap(({ approvalId, itemId, title, critical, ownerDecides }) => [
          `Approval ${approvalId}${itemId ? ` of ${itemId}` : ""}: ${quoted(title)}. Critical: ${critical}`,
          ...ownerDecides.map((line) => `  ${line}`),
        ]),
        ...questions.found.flatMap(({ itemId, text, options, waitUntil }) => [
          `Question of the agent on ${itemId}, until ${waitUntil}: ${quoted(text)}`,
          ...options.map((option, index) => `  ${index + 1}  ${quoted(option)}`),
        ]),
        ...steps.found.map(({ stepId, goal }) => `Step ${stepId}: ${quoted(goal)}`),
      ];
      const end = [
        ...(unknown.length ? [`Unknown, because it can't be read: ${unknown.sort().join(", ")}.`] : []),
        ...(more ? ["There may be more than is shown."] : []),
      ];
      return {
        status: "ok",
        data: { approvals: approvals.found, questions: questions.found, steps: steps.found, unknown, more },
        text: [...lines, ...end].join("\n") || "Nothing waits for the owner.",
      };
    });
  }

  return {
    name: "waiting",
    summary: "Show what waits for the owner: approvals, questions of an agent and steps only a person can do.",
    usage: "[--wait <seconds>] [--json]",
    options: { wait: { type: "string" } },
    async run({ args, options: { wait }, project }) {
      const seconds = waitSeconds(wait);
      if (args.length || (wait !== undefined && seconds === undefined))
        return { status: "usage", message: `use ${PROGRAM} waiting [--wait <1 to ${MAX_WAIT_SECONDS} seconds>]` };
      return seconds === undefined ? look(project) : lookUntil(() => look(project), seconds, nothingWaits);
    },
  };
}
