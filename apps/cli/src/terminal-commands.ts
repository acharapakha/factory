import { randomUUID } from "node:crypto";
import { ApiError, type StepUpOptions } from "@acharapakha/factory-contracts/sdk";
import { approvalCard } from "./approval-card.ts";
import type { Client, createCommands } from "./commands.ts";
import type { Outcome, Verb } from "./index.ts";
import { startVerb } from "./intake.ts";
import { commandLine, PROGRAM } from "./program.ts";
import { reasonText } from "./reason-text.ts";
import { ID } from "./receipt-store.ts";

type Commands = ReturnType<typeof createCommands>;
type Work = Awaited<ReturnType<Client["getWorkStatus"]>>;
type Reason = Awaited<ReturnType<Client["getWorkReason"]>>;
type Progress = Awaited<ReturnType<Client["getWorkProgress"]>>;

const stateLabel = (state: string) => (state === "unknown" ? "Unknown" : state);

/** The approvals the item waits for now. Null when that can't be said for sure. */
async function waitingApprovals(client: Client, itemId: string, call: Parameters<Client["getInbox"]>[1]) {
  try {
    const { entries, next } = await client.getInbox({ state: "open", limit: 100 }, call);
    const ids = entries.flatMap(({ thread, body: { value } }) =>
      thread?.itemId === itemId &&
      value.variant === "inline" &&
      value.data.variant === "approval" &&
      value.data.view.state === "pending"
        ? [value.data.view.scope.approvalId]
        : [],
    );
    // More pages may hold more of them.
    return ids.length === 0 && next !== undefined ? null : ids;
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

const minute = (instant: string) => `${new Date(instant).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Nothing for a server from before this read. */
function pullRequestLines({ pullRequest }: Partial<Progress>, over: boolean): string[] {
  switch (pullRequest?.variant) {
    case undefined:
      return [];
    case "none":
      return [`Pull request: ${over ? "None" : "None yet"}`];
    case "unknown":
      return [
        "Pull request: Unknown. The factory's records can't tell whether one was opened. Look in the repository.",
      ];
    case "known": {
      const { repository, number, url, mergeRevision } = pullRequest;
      return [
        `Pull request: ${url ?? `#${number} in ${repository}. Its address is unknown.`}`,
        ...(mergeRevision === undefined ? [] : [`Merge commit: ${mergeRevision}`]),
      ];
    }
  }
}

/** The names of the failed checks, if that is what a merge waits for. The server has made plain identifiers of them. */
function failedChecks(reason: string | undefined): string[] | undefined {
  const [code, ...names] = reason?.split(":") ?? [];
  return code === "ci_failed" ? names : undefined;
}

/** What a merge waits for, when it is more than a check that still runs. What is missing can follow after a colon. */
function missingCheck(reason: string): string {
  const [code, ...name] = reason.split(":");
  switch (code) {
    case "ci_never_started":
      return "No check has appeared for the commit yet.";
    case "ci_check_missing":
      return `A check that the merge needs has not passed yet${name.length ? `: ${name.join(":")}` : ""}.`;
    case "ci_only_skipped":
      return "So far every check was skipped or neutral.";
    default:
      return `Reason: ${reason}.`;
  }
}

function waitLines(
  { status, tasks }: Work,
  { ciWaitUntil }: Partial<Reason>,
  progress: Partial<Progress>,
  approvals: readonly string[] | null,
  cancel: string,
): string[] {
  const { waitsFor, pullRequest } = progress;
  const until = ciWaitUntil === undefined ? "" : ` until ${minute(ciWaitUntil)}`;
  const otherwise = "If they are not green in time, nothing is merged and the item ends.";
  switch (waitsFor?.kind) {
    case "run_slot":
      return ["Waiting for a free run slot."];
    case "checks": {
      const failed = failedChecks(waitsFor.reason);
      if (failed)
        return [
          `A check on the pull request failed${failed.length ? `: ${failed.join(", ")}` : ""}. The factory waits${until} for a new run. You can run the failed check again at the code host, or end the item with: ${cancel}`,
          `The change is merged only when all checks are green. ${otherwise}`,
        ];
      return [
        `Waiting for the checks on the pull request${until}. The change is merged only when they are green. If one fails, there is a short time to run it again. ${otherwise}${waitsFor.reason === undefined ? "" : ` ${missingCheck(waitsFor.reason)}`}`,
      ];
    }
    case "code_host":
      return [`Waiting for the code host, which can't be read at the moment. The factory asks again${until}.`];
    case undefined:
      break;
    default:
      return [`Waiting for: ${waitsFor?.kind}`];
  }
  if (pullRequest?.variant === "known" && pullRequest.mergeRevision !== undefined) return [];
  if (ciWaitUntil !== undefined && Date.parse(ciWaitUntil) <= Date.now())
    return [
      `The time to wait for the checks or for the code host was over at ${minute(ciWaitUntil)}. Nothing newer is recorded.`,
    ];
  // Only a server from before this read can't say which of the two it is, or that the wait is over.
  if (until && !pullRequest)
    return [
      `Shipping: waiting for the checks or for the code host${until}. The change is merged only when they are green. If they fail or take longer, nothing is merged and the item ends.`,
    ];
  // A task that runs or waits for an answer says so itself, below.
  const working =
    tasks.variant === "known" && tasks.items.some(({ state }) => state === "running" || state.startsWith("waiting_"));
  const quiet = ["received", "triaging", "ready", "running"].includes(status) && !working && approvals?.length === 0;
  // A server from before this read can't be asked, so nothing is said about what it lacks.
  return quiet && pullRequest
    ? ["Waiting for: Unknown. The records name nothing that it waits for now. It may be at work."]
    : [];
}

function workText(
  work: Work,
  reason: Partial<Reason>,
  progress: Partial<Progress>,
  approvals: readonly string[] | null,
  cancel: string,
): string {
  const { itemId, status, stage, tasks, openSteers, spend } = work;
  const spent = `Spend: ${
    spend.variant === "unknown"
      ? "Unknown"
      : spend.totalsByCurrency
          .map(({ total, measurementQuality }) => `${total.amount} ${total.currency} (${measurementQuality})`)
          .join(", ") || "Zero measured spend"
  }`;
  const why = reason.endReason === undefined ? "Unknown" : reasonText(reason.endReason);
  switch (status) {
    // An item closes only after it was delivered.
    case "delivered":
    case "closed":
      return [
        `Item ${itemId}: delivered`,
        // Only a recorded merge proves one.
        `${progress.pullRequest?.variant === "known" && progress.pullRequest.mergeRevision !== undefined ? "The change is merged. " : ""}The work on this ticket is done.`,
        ...pullRequestLines(progress, true),
        spent,
      ].join("\n");
    case "failed":
    case "cancelled":
      return [`Item ${itemId}: ${status}`, `Why it ended: ${why}`, ...pullRequestLines(progress, true), spent].join(
        "\n",
      );
  }
  const taskLines =
    tasks.variant === "unknown"
      ? ["Tasks: Unknown"]
      : [
          `Tasks: ${tasks.items.length === 0 ? "None" : tasks.items.length}`,
          ...tasks.items.map(
            ({ assignmentId, state, run }) =>
              `  ${assignmentId}: ${stateLabel(state)}${run ? ` (${run.runId}: ${stateLabel(run.phase)})` : ""}`,
          ),
          ...(tasks.omitted ? [`  ${tasks.omitted} more tasks`] : []),
        ];
  return [
    `Item ${itemId}: ${stateLabel(status)}`,
    ...pullRequestLines(progress, false),
    ...waitLines(work, reason, progress, approvals, cancel),
    `Waiting for your approval: ${approvals === null ? "Unknown" : approvals.join(", ") || "None"}`,
    `Stage: ${stage ? `${stage.stageId} (${stateLabel(stage.state)}, traversal ${stage.traversalSeq})` : "Unknown"}`,
    ...taskLines,
    `Open steers: ${openSteers.variant === "unknown" ? "Unknown" : openSteers.items.length + openSteers.omitted}`,
    spent,
  ].join("\n");
}

function decisionVerb(commands: Commands, name: "approve" | "reject"): Verb {
  const reject = name === "reject";
  const operation = "SubmitApprovalDecision";
  return {
    name,
    summary: reject
      ? 'Reject <approval> "<reason>".'
      : "Review and approve <approval>. Without a terminal, --yes <digest> approves what has that digest, if the factory asks for no code.",
    options: {
      "command-id": { type: "string" },
      full: { type: "boolean" },
      ...(!reject && { yes: { type: "string" } }),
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
            : `use ${PROGRAM} approve <approval> [--full] [--yes <digest>] [--command-id <id>]`,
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
        show(approvalCard(view, project, full));
        if (view.state !== "pending") return { status: "refused", code: "approval_closed" };
        if (!view.actions.some(({ operationId }) => operationId === operation))
          return { status: "refused", code: "approval_unavailable" };
        const { yes } = options;
        if (yes !== undefined && yes !== expectedDigest) return { status: "refused", code: "approval_digest_differs" };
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
            show(["Approval changed. Current state:", ...approvalCard(updated, project, full)]);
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
          return { status: "usage", message: "several runs are open; name one of those in status" };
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
        if (others.length) return { status: "usage", message: "several runs are stopped; name one of those in status" };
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
            data: { ...work, ...reason, ...progress, waitingApprovals: approvals },
            text: workText(work, reason, progress, approvals, commandLine(project, "cancel", id)),
          };
        });
      },
    },
    stopVerb(commands),
    resumeVerb(commands),
    cancelVerb(commands),
    decisionVerb(commands, "approve"),
    decisionVerb(commands, "reject"),
  ];
}
