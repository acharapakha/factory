import { randomUUID } from "node:crypto";
import { ApiError, type StepUpOptions } from "@acharapakha/factory-contracts/sdk";
import { approvalCard } from "./approval-card.ts";
import type { Client, createCommands } from "./commands.ts";
import { diffVerb, READ_CHANGE } from "./diff-verb.ts";
import type { Outcome, Verb } from "./index.ts";
import { startVerb } from "./intake.ts";
import { commandLine, PROGRAM } from "./program.ts";
import { digest, ID } from "./receipt-store.ts";
import { type OpenApproval, type Progress, type Reason, workText } from "./status-text.ts";

type Commands = ReturnType<typeof createCommands>;

/** The approvals the item waits for now. Null when that can't be said for sure. */
async function waitingApprovals(
  client: Client,
  itemId: string,
  call: Parameters<Client["getInbox"]>[1],
): Promise<OpenApproval[] | null> {
  try {
    const { entries, next } = await client.getInbox({ state: "open", limit: 100 }, call);
    const open = entries.flatMap(({ thread, createdAt, body: { value } }) =>
      thread?.itemId === itemId &&
      value.variant === "inline" &&
      value.data.variant === "approval" &&
      value.data.view.state === "pending"
        ? [{ approvalId: value.data.view.scope.approvalId, createdAt }]
        : [],
    );
    // More pages may hold more of them.
    return open.length === 0 && next !== undefined ? null : open;
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/** The item of an approval that was just decided. The decision stands, so a failed read only leaves the item unnamed. */
async function itemOfApproval(client: Client, approvalId: string, call: Parameters<Client["getInbox"]>[1]) {
  try {
    // The newest change comes first.
    const { entries } = await client.getInbox({ state: "all", limit: 10 }, call);
    return entries.find(
      ({ body: { value } }) =>
        value.variant === "inline" &&
        value.data.variant === "approval" &&
        value.data.view.scope.approvalId === approvalId,
    )?.thread?.itemId;
  } catch {
    return undefined;
  }
}

const whatNow = (decision: "approve" | "reject", status: string) =>
  decision === "approve"
    ? `Approved. The decision is stored. The worker ships the change, or does so as soon as it runs again. It is merged when the checks are green, which can take a while. See how far it is with: ${status}`
    : `Rejected. Nothing of this change is pushed or merged, and the work on this ticket ends. For another attempt, write into the ticket what should be different and start it again. See the end with: ${status}`;

type Approval = Awaited<ReturnType<Client["getApproval"]>>;
type Mark = Awaited<ReturnType<Client["getApprovalMark"]>>;

/** What the evidence of an approval names when no rule found anything. */
const EMPTY_MARK = digest('{"hits":[]}');

/** Not critical is only what the approval's own evidence says, too. Any answer that doesn't fit together is `unknown`. */
function criticalOf({ scope, bundle }: Approval, read: Mark | null) {
  const hits = read?.scopeDigest === scope.scopeDigest ? read.mark?.hits : undefined;
  if (read?.state === "critical" && hits?.length) return { state: "critical", hits } as const;
  const [named, ...others] = bundle.items.filter(({ ref }) => ref.kind === "critical_mark");
  const empty = hits?.length === 0 && named?.digest === EMPTY_MARK && others.length === 0;
  return read?.state === "not_critical" && empty
    ? ({ state: "not_critical", hits } as const)
    : ({ state: "unknown" } as const);
}

function decisionVerb(commands: Commands, name: "approve" | "reject"): Verb {
  const reject = name === "reject";
  const operation = "SubmitApprovalDecision";
  return {
    name,
    summary: reject
      ? 'Reject <approval> "<reason>".'
      : "Review and approve <approval>. Without a terminal, --yes <digest> approves what has that digest, if the factory asks for no code. With --unless-critical it approves nothing that may need the owner.",
    options: {
      "command-id": { type: "string" },
      full: { type: "boolean" },
      ...(!reject && { yes: { type: "string" }, "unless-critical": { type: "boolean" } }),
    },
    async run({ args, options, project, show, requireHiddenInput, askHidden, ask }) {
      const [id, note] = args;
      const full = options.full === true;
      const commandId = options["command-id"] ?? randomUUID();
      if (
        args.length !== (reject ? 2 : 1) ||
        id === undefined ||
        !ID.test(id) ||
        (reject && !note?.trim()) ||
        typeof commandId !== "string" ||
        !ID.test(commandId)
      )
        return {
          status: "usage",
          message: reject
            ? `use ${PROGRAM} reject <approval> "<reason>" [--full] [--command-id <id>]`
            : `use ${PROGRAM} approve <approval> [--full] [--yes <digest>] [--unless-critical] [--command-id <id>]`,
        };

      return commands.read(project, ["GetApproval", operation, "GetCommand"], async (scope, call) => {
        let view: Awaited<ReturnType<Client["getApproval"]>>;
        try {
          view = await scope.client.getApproval(id, call);
        } catch (error) {
          if (error instanceof ApiError && error.problem.code === "access_denied")
            show(["Nothing is waiting for you at that approval ID."]);
          throw error;
        }
        const expectedDigest = view.scope.scopeDigest;
        // A server from before this read, or an answer about another state of the approval, says nothing.
        const read = scope.operations.includes("GetApprovalMark")
          ? await scope.client.getApprovalMark(id, call).catch((error: unknown) => {
              if (error instanceof ApiError) return null;
              throw error;
            })
          : null;
        const critical = criticalOf(view, read);
        const shown = { full, readable: scope.operations.includes(READ_CHANGE) };
        show(approvalCard(view, project, shown), { critical });
        if (view.state !== "pending") return { status: "refused", code: "approval_closed" };
        if (!view.actions.some(({ operationId }) => operationId === operation))
          return { status: "refused", code: "approval_unavailable" };
        const { yes } = options;
        if (yes !== undefined && yes !== expectedDigest) return { status: "refused", code: "approval_digest_differs" };
        if (options["unless-critical"] === true && critical.state !== "not_critical")
          return {
            status: "refused",
            code: critical.state === "critical" ? "approval_critical" : "approval_critical_unknown",
          };
        const confirmed = async () =>
          yes === expectedDigest || (await ask("Type yes to approve this digest:")) === "yes";

        const payload = reject
          ? ({ expectedDigest, decision: "deny", note: note ?? "" } as const)
          : ({ expectedDigest, decision: "approve" } as const);
        const refresh = async (outcome: Outcome): Promise<Outcome> => {
          if ((outcome.status !== "declined" && outcome.status !== "refused") || outcome.code !== "stale_revision")
            return outcome;
          try {
            const updated = await scope.client.getApproval(id, call);
            show(["Approval changed. Current state:", ...approvalCard(updated, project, shown)]);
          } catch {
            show(["Approval changed. The current request is unavailable."]);
          }
          return outcome;
        };

        let stepUp: StepUpOptions["stepUp"] | undefined;
        let coded = false;
        if (!reject && view.stepUpRequired) {
          if (["IssueApprovalChallenge", "GetApprovalQuestion"].some((op) => !scope.operations.includes(op)))
            return { status: "refused", code: "operation_unavailable" };
          if (yes === undefined) requireHiddenInput();
          const challengeReceipt = await commands.submit({
            project: scope.project,
            commandId: randomUUID(),
            operation: "IssueApprovalChallenge",
            input: { id, expectedDigest },
            send: (client, commandId, input, request) =>
              client.issueApprovalChallenge(
                input.id,
                {
                  commandId,
                  schemaId: "urn:factory:human-desk:IssueApprovalChallenge:1",
                  payload: { expectedDigest: input.expectedDigest },
                },
                request,
              ),
          });
          if (challengeReceipt.status !== "applied") {
            if (
              (challengeReceipt.status === "declined" || challengeReceipt.status === "refused") &&
              ["access_denied", "invalid_request", "step_up_unavailable"].includes(challengeReceipt.code)
            )
              return { ...challengeReceipt, code: "approval_challenge_unavailable" };
            return refresh(challengeReceipt);
          }
          const challenge = await scope.client.getApprovalQuestion(id, call).catch((error: unknown) => {
            if (error instanceof ApiError && error.problem.code === "access_denied") return undefined;
            throw error;
          });
          if (challenge?.state !== "issued" || Date.parse(challenge.expiresAt) <= Date.now())
            return { status: "refused", code: "approval_challenge_unavailable" };
          const { challengeId, method } = challenge;
          if (method === "yes") {
            if (!(await confirmed())) return { status: "refused", code: "approval_cancelled" };
            stepUp = { challengeId, proof: "yes" };
          } else {
            if (yes !== undefined) return { status: "refused", code: "approval_code_required" };
            const proof = await askHidden("One-time approval code:");
            if (!/^[!-~]{1,256}$/.test(proof) || proof.includes(","))
              return { status: "refused", code: "approval_code_refused" };
            stepUp = { challengeId, proof };
            coded = true;
          }
        } else if (!reject && !(await confirmed())) {
          return { status: "refused", code: "approval_cancelled" };
        }

        const outcome = await commands.submit({
          project: scope.project,
          commandId,
          operation,
          input: { id, payload },
          send: (client, commandId, input, request) =>
            client.submitApprovalDecision(
              input.id,
              {
                commandId,
                schemaId: "urn:factory:security:SubmitApprovalDecision:1",
                payload: input.payload,
              },
              { ...request, ...(stepUp && { stepUp }) },
            ),
        });
        if (stepUp && (outcome.status === "declined" || outcome.status === "refused")) {
          if (coded && ["invalid_request", "invalid_code"].includes(outcome.code))
            return { ...outcome, code: "approval_code_refused" };
          if (["access_denied", "step_up_unavailable"].includes(outcome.code)) {
            const now = await scope.client.getApprovalQuestion(id, call).catch(() => undefined);
            const over = now?.state === "expired" || (now && now.challengeId !== stepUp.challengeId);
            if (over) return { ...outcome, code: "approval_challenge_expired" };
            // Its text speaks of codes, so it isn't for an answer without one.
            if (coded) return { ...outcome, code: "approval_challenge_unavailable" };
          }
        }
        if (outcome.status === "applied" && view.scope.kind === "gate") {
          const item = scope.operations.includes("GetInbox") ? await itemOfApproval(scope.client, id, call) : undefined;
          return { ...outcome, note: whatNow(name, commandLine(project, "status", item ?? "<item>")) };
        }
        return refresh(outcome);
      });
    },
  };
}

const commandOption = { "command-id": { type: "string" } } as const;

const OVER: readonly string[] = ["stopped", "cancelled", "failed", "superseded", "completed"];

function stopVerb(commands: Commands): Verb {
  return {
    name: "stop",
    summary: "Stop the open run of <item>, or the named one: stop <item> [<run>].",
    options: commandOption,
    async run({ args, options, project }) {
      const [id, named] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (args.length < 1 || args.length > 2 || !id || !ID.test(id) || typeof commandId !== "string")
        return { status: "usage", message: `use ${PROGRAM} stop <item> [<run>] [--command-id <id>]` };
      return commands.read(project, ["GetWorkStatus", "StopWork", "GetCommand"], async (scope, request) => {
        const { tasks } = await scope.client.getWorkStatus(id, request);
        const runs = tasks.variant === "known" ? tasks.items.flatMap(({ run }) => run ?? []) : [];
        const chosen = runs.filter(({ runId, phase }) =>
          named === undefined ? !OVER.includes(phase) : runId === named,
        );
        const [run] = chosen;
        if (!run) return { status: "refused", code: "no_open_run" };
        if (chosen.length > 1)
          return { status: "usage", message: "several runs are open; name one of those in status --json" };
        const outcome = await commands.submit({
          commandId,
          project: scope.project,
          operation: "StopWork",
          input: { id, payload: { runId: run.runId } },
          send: (client, command, { id, payload }, call) =>
            client.stopWork(id, { commandId: command, schemaId: "urn:factory:work:StopWork:1", payload }, call),
        });
        if (outcome.status !== "applied") return outcome;
        const [resume, cancel] = ["resume", "cancel"].map((name) => commandLine(project, name, id));
        return {
          ...outcome,
          note: `The agent's run is being stopped. The item then waits for you, without a limit. Let the run go on with: ${resume} or end the item with: ${cancel}`,
        };
      });
    },
  };
}

function resumeVerb(commands: Commands): Verb {
  return {
    name: "resume",
    summary: "Let the stopped run of <item> go on, or the named one: resume <item> [<run>].",
    options: commandOption,
    async run({ args, options, project }) {
      const [id, named] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (args.length < 1 || args.length > 2 || !id || !ID.test(id) || typeof commandId !== "string")
        return { status: "usage", message: `use ${PROGRAM} resume <item> [<run>] [--command-id <id>]` };
      return commands.read(project, ["GetWorkStatus", "ResumeWork", "GetCommand"], async (scope, request) => {
        const { tasks, revision } = await scope.client.getWorkStatus(id, request);
        const runs = tasks.variant === "known" ? tasks.items.flatMap(({ run }) => run ?? []) : [];
        // A run that is still being stopped takes the command right after that.
        const [run, ...others] = runs.filter(
          ({ runId, phase }) => ["stopping", "stopped"].includes(phase) && runId === (named ?? runId),
        );
        if (!run) return { status: "refused", code: "no_stopped_run" };
        if (others.length)
          return { status: "usage", message: "several runs are stopped; name one of those in status --json" };
        if (revision === undefined) return { status: "refused", code: "request_failed" };
        const outcome = await commands.submit({
          commandId,
          project: scope.project,
          operation: "ResumeWork",
          input: { id, expectedRevision: revision, runId: run.runId },
          send: (client, command, { id, expectedRevision, runId }, call) =>
            client.resumeWork(
              id,
              {
                commandId: command,
                schemaId: "urn:factory:work:ResumeWork:1",
                expectedRevision,
                payload: { target: { variant: "run", runId } },
              },
              call,
            ),
        });
        if (outcome.status !== "applied") return outcome;
        return {
          ...outcome,
          note: `The run goes on as soon as a run slot is free. If the agent had finished this step, its result counts. If not, a new session starts the step from its beginning: the files and commits from before the stop are lost. See how far it is with: ${commandLine(project, "status", id)}`,
        };
      });
    },
  };
}

function cancelVerb(commands: Commands): Verb {
  return {
    name: "cancel",
    summary: 'End the work on <item> for good: cancel <item> ["<reason>"].',
    options: commandOption,
    async run({ args, options, project }) {
      const [id, reason] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (args.length < 1 || args.length > 2 || !id || !ID.test(id) || reason === "" || typeof commandId !== "string")
        return { status: "usage", message: `use ${PROGRAM} cancel <item> ["<reason>"] [--command-id <id>]` };
      return commands.read(project, ["GetWorkStatus", "CancelWork", "GetCommand"], async (scope, request) => {
        const { revision } = await scope.client.getWorkStatus(id, request);
        if (revision === undefined) return { status: "refused", code: "request_failed" };
        return commands.submit({
          commandId,
          project: scope.project,
          operation: "CancelWork",
          input: { id, expectedRevision: revision, ...(reason !== undefined && { reason }) },
          send: (client, command, { id, expectedRevision, reason }, call) =>
            client.cancelWork(
              id,
              {
                commandId: command,
                schemaId: "urn:factory:work:CancelWork:1",
                expectedRevision,
                payload: { target: { variant: "item" }, ...(reason !== undefined && { reason }) },
              },
              call,
            ),
        });
      });
    },
  };
}

export function terminalVerbs(commands: Commands): readonly Verb[] {
  return [
    startVerb(commands),
    {
      name: "status",
      summary: "Show progress on <item>.",
      run: async ({ args, project }) => {
        const [id] = args;
        if (args.length !== 1 || id === undefined || !ID.test(id))
          return { status: "usage", message: `use ${PROGRAM} status <item>` };
        return commands.read(project, ["GetWorkStatus"], async ({ client, operations }, call) => {
          let work = await client.getWorkStatus(id, call);
          let reason: Partial<Reason> = {};
          let progress: Partial<Progress> = {};
          // A server from before this read says nothing about reasons.
          if (operations.includes("GetWorkReason")) {
            // The reason names no revision. It belongs to the status only when the item did not move around it.
            for (let tries = 1; ; tries += 1) {
              const before = work;
              reason = await client.getWorkReason(id, call);
              let until = reason.ciWaitUntil;
              if (operations.includes("GetWorkProgress")) {
                progress = await client.getWorkProgress(id, call);
                // A check that fails moves the end of the wait, but not the item.
                ({ ciWaitUntil: until } = await client.getWorkReason(id, call));
              }
              work = await client.getWorkStatus(id, call);
              // A start that is refused has no transition, so its revision stays and only the status changes.
              if (work.revision === before.revision && work.status === before.status && until === reason.ciWaitUntil)
                break;
              if (tries === 3) return { status: "refused", code: "request_failed" };
            }
          }
          const approvals = operations.includes("GetInbox") ? await waitingApprovals(client, id, call) : null;
          return {
            status: "ok",
            data: {
              ...work,
              ...reason,
              ...progress,
              waitingApprovals: approvals?.map(({ approvalId }) => approvalId) ?? null,
            },
            text: workText({ work, reason, progress, approvals, readable: operations.includes(READ_CHANGE), project }),
          };
        });
      },
    },
    stopVerb(commands),
    resumeVerb(commands),
    cancelVerb(commands),
    diffVerb(commands),
    decisionVerb(commands, "approve"),
    decisionVerb(commands, "reject"),
  ];
}
