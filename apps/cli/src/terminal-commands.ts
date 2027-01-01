import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { ApiError, type CallOptions, type StepUpOptions } from "@acharapakha/factory-contracts/sdk";
import {
  commandLine,
  deliveryLine,
  failedCheckText,
  missingWorkflowCommand,
  notMoving,
  PROGRAM,
  quoted,
  readRoundRetry,
  reasonText,
  resumeTakenOverConversation,
  TAKEOVER_DETAILS_UNAVAILABLE,
  TAKEOVER_GRANT,
  type TakeoverActor,
  type TakeoverDetails,
  type TrackerStatus,
} from "@acharapakha/factory-contracts/words";
import { type Approval, approvalCard, mergeOnly } from "./approval-card.ts";
import type { Client, createCommands } from "./commands.ts";
import { checkedRefusal, criticalOf, criticalRefusal } from "./critical.ts";
import { diffVerb, READ_CHANGE } from "./diff-verb.ts";
import { handoffsVerb } from "./handoffs.ts";
import type { Outcome, Verb } from "./index.ts";
import { startVerb, ticketVerb } from "./intake.ts";
import { listVerb } from "./list-verb.ts";
import { itemOfApproval, openApprovals } from "./open-approvals.ts";
import { ID } from "./receipt-store.ts";
import { directionVerb, resultVerb } from "./result.ts";
import { type Review, type ReviewHistory, reviewLines } from "./review-text.ts";
import { returnsOf, sendBackVerb } from "./send-back.ts";
import { statusCosts } from "./spend-text.ts";
import { endWord, type Progress, type Reason, type Usage, withTrackerStatus, workText } from "./status-text.ts";
import { stepsVerb, stepText } from "./steps.ts";
import { suggestionsVerb } from "./suggestions.ts";
import { answerVerb, steerVerb, talkVerb } from "./talk.ts";
import { itemOfTicket } from "./ticket-item.ts";
import type { Timing } from "./timing-text.ts";
import { lookUntil, MAX_WAIT_SECONDS, waitSeconds } from "./wait.ts";
import { withdrawVerb } from "./withdraw.ts";

type Commands = ReturnType<typeof createCommands>;

/** What the item has used. Only the owner may see it. Whatever goes wrong here, the rest of the status stands. */
async function usageOf(client: Client, itemId: string, call: Parameters<Client["getSpend"]>[2]): Promise<Usage | null> {
  try {
    return await client.getSpend(itemId, "own", call);
  } catch {
    return null;
  }
}

/** Where the item's time went. Like its use, it is left out when it can't be read. */
async function timingOf(client: Client, itemId: string, call: Parameters<Client["getWorkTiming"]>[1]) {
  try {
    return await client.getWorkTiming(itemId, call);
  } catch {
    return null;
  }
}

/** What was approved for the item so far, newest first. Null when that can't be read. */
async function givenApprovals(client: Client, itemId: string, call: Parameters<Client["getInbox"]>[1]) {
  try {
    const { entries } = await client.getInbox({ state: "all", limit: 100 }, call);
    return entries.flatMap(({ thread, body: { value } }) => {
      if (thread?.itemId !== itemId || value.variant !== "inline" || value.data.variant !== "approval") return [];
      const { state, title, scope, actions } = value.data.view;
      const canTakeBack = actions.some(({ operationId }) => operationId === "WithdrawApproval");
      return state === "approved" || state === "consumed" ? [{ approvalId: scope.approvalId, title, canTakeBack }] : [];
    });
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

function whatNow(decision: "approve" | "reject", steps: Approval["scope"]["steps"], status: string) {
  if (steps.length === 2 && steps[0]?.action === "git_push" && decision === "approve")
    return `Approved. The worker will push the change and ${steps[1]?.action === "update_pr" ? "update" : "open"} the pull request. The merge needs a separate approval. Follow the work with: ${status}`;
  if (mergeOnly(steps))
    return decision === "approve"
      ? `Approved. The worker will merge the open pull request when the checks are green. Follow the work with: ${status}`
      : `Rejected. The pull request stays open and work on this ticket ends. See the end with: ${status}`;
  return decision === "approve"
    ? `Approved. The decision is stored. The worker ships the change, or does so as soon as it runs again. It is merged when the checks are green, which can take a while. See how far it is with: ${status}`
    : `Rejected. Nothing of this change is pushed or merged, and the work on this ticket ends. For another attempt, write into the ticket what should be different and start it again. See the end with: ${status}`;
}

function decisionVerb(commands: Commands, name: "approve" | "reject"): Verb {
  const reject = name === "reject";
  const operation = "SubmitApprovalDecision";
  return {
    name,
    summary: reject
      ? 'Reject <approval> "<reason>".'
      : "Review and approve <approval>. With --digest <digest> it asks only if the request still has that digest. Without a terminal, --yes <digest> approves what has that digest, if the factory asks for no code. With --unless-critical it refuses any finding or unknown mark. A program can use --checked <rule,rule> to name each rule it reviewed on this digest.",
    options: {
      "command-id": { type: "string" },
      full: { type: "boolean" },
      ...(!reject && {
        digest: { type: "string" },
        yes: { type: "string" },
        "unless-critical": { type: "boolean" },
        checked: { type: "string" },
      }),
    },
    async run({ args, options, project, show, requireHiddenInput, askHidden, ask }) {
      const [id, note] = args;
      const checked = typeof options.checked === "string" ? options.checked.split(",") : undefined;
      const full = options.full === true;
      const commandId = options["command-id"] ?? randomUUID();
      if (
        args.length !== (reject ? 2 : 1) ||
        (checked && options["unless-critical"] === true) ||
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
            : `use ${PROGRAM} approve <approval> [--full] [--digest <digest>] [--yes <digest>] [--unless-critical | --checked <rule,rule>] [--command-id <id>]`,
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
        const refusal = options["unless-critical"] === true ? criticalRefusal(critical) : undefined;
        if (refusal) return refusal;
        const offers = (wanted: string) => view.actions.some(({ operationId }) => operationId === wanted);
        if (checked) {
          const mismatch = checkedRefusal(critical, checked);
          if (mismatch) return mismatch;
          if (offers("IssueApprovalChallenge")) return { status: "refused", code: "approval_unavailable" };
        }
        if (!offers(operation)) return { status: "refused", code: "approval_unavailable" };
        if (!reject && !checked && !offers("IssueApprovalChallenge") && critical.state === "critical")
          return { status: "refused", code: "approval_checks_differ" };
        const { digest, yes } = options;
        if ([digest, yes].some((named) => named !== undefined && named !== expectedDigest))
          return { status: "refused", code: "approval_digest_differs" };
        const confirmed = async () =>
          yes === expectedDigest || (await ask("Type yes to approve this digest:")) === "yes";

        const payload = reject
          ? ({ expectedDigest, decision: "deny", note: note ?? "" } as const)
          : ({ expectedDigest, decision: "approve", ...(checked && { checked }) } as const);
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
        // A program with its own login is asked no question. The service offers it only what it may approve alone.
        if (!reject && offers("IssueApprovalChallenge")) {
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
          return {
            ...outcome,
            note: whatNow(name, view.scope.steps, commandLine(project, "status", item ?? "<item>")),
          };
        }
        return refresh(outcome);
      });
    },
  };
}

const commandOption = { "command-id": { type: "string" } } as const;

const OVER: readonly string[] = ["stopped", "cancelled", "failed", "superseded", "completed"];

function openVerb(commands: Commands): Verb {
  const usage = "<item|ticket> [<run>] [--editor <name>]";
  return {
    name: "open",
    usage,
    summary: "Open the agent's own workspace folder in a local editor.",
    options: { editor: { type: "string" } },
    async run({ args, project, options: { editor } }) {
      const [id, runId] = args;
      if (
        !id ||
        args.length > 2 ||
        !args.every((value) => ID.test(value)) ||
        (editor !== undefined && (typeof editor !== "string" || !editor))
      )
        return { status: "usage", message: `use ${PROGRAM} open ${usage}` };
      const ticket = TICKET_KEY.test(id);
      return commands.read(project, ticket ? ["ListWork"] : [], async (scope, call) => {
        const itemId = ticket ? await itemOfTicket(scope.client, id, call) : id;
        if (!itemId)
          return { status: "refused", code: "ticket_not_started", sentence: "This ticket has no workspace folder." };
        const input = { requestId: randomUUID(), targetProjectId: scope.project, itemId, runId, editor };
        const { answer } = await scope.client.openRunFolder(input as Parameters<Client["openRunFolder"]>[0], call);
        if (answer.variant === "refused") return { status: "refused", code: "open_refused", sentence: answer.reason };
        return { status: "ok", data: answer, text: `Opened in ${answer.editor}.\n${answer.warning}` };
      });
    },
  };
}

/** No run can exist yet. */
const STARTING: readonly string[] = ["received", "triaging", "awaiting_type", "ready"];

function stopVerb(commands: Commands): Verb {
  return {
    name: "stop",
    summary:
      "Stop the open run of <item>, or the named one: stop <item> [<run>]. A waiting item without a run is paused.",
    options: commandOption,
    async run({ args, options, project }) {
      const [id, named] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (args.length < 1 || args.length > 2 || !id || !ID.test(id) || typeof commandId !== "string")
        return { status: "usage", message: `use ${PROGRAM} stop <item> [<run>] [--command-id <id>]` };
      return commands.read(project, ["GetWorkStatus", "StopWork", "GetCommand"], async (scope, request) => {
        const { status, revision, tasks } = await scope.client.getWorkStatus(id, request);
        const runs = tasks.variant === "known" ? tasks.items.flatMap(({ run }) => run ?? []) : [];
        const waits =
          named === undefined &&
          (status === "running" || STARTING.includes(status)) &&
          runs.every(({ phase }) => phase !== "stopped" && OVER.includes(phase));
        if (waits && revision !== undefined && scope.operations.includes("PauseWork")) {
          const outcome = await commands.submit({
            commandId,
            project: scope.project,
            operation: "PauseWork",
            input: { id, expectedRevision: revision },
            send: (client, command, { id, expectedRevision }, call) =>
              client.pauseWork(
                id,
                { commandId: command, schemaId: "urn:factory:work:PauseWork:1", expectedRevision, payload: {} },
                call,
              ),
          });
          if (outcome.status !== "applied") return outcome;
          return {
            ...outcome,
            note: `No run was open, so the item itself was stopped. It starts nothing new until you let it go on with: ${commandLine(project, "resume", id)} or see how to cancel it with: ${commandLine(project, "status", id)}`,
          };
        }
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
        const resume = commandLine(project, "resume", id);
        return {
          ...outcome,
          note: `The agent's run is being stopped. The item then waits for you, without a limit. Let the run go on with: ${resume} or see how to cancel it with: ${commandLine(project, "status", id)}`,
        };
      });
    },
  };
}

function resumeVerb(commands: Commands): Verb {
  return {
    name: "resume",
    summary:
      "Use resume <item> to start a scheduled retry or let a paused item or its stopped run go on. Use resume <item> <run> for a particular run.",
    options: commandOption,
    async run({ args, options, project }) {
      const [id, named] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (args.length < 1 || args.length > 2 || !id || !ID.test(id) || typeof commandId !== "string")
        return { status: "usage", message: `use ${PROGRAM} resume <item> [<run>] [--command-id <id>]` };
      return commands.read(project, ["GetWorkStatus", "ResumeWork", "GetCommand"], async (scope, request) => {
        const { status, tasks, revision } = await scope.client.getWorkStatus(id, request);
        const retry =
          named === undefined &&
          status === "running" &&
          scope.operations.includes("GetWorkReason") &&
          readRoundRetry(await scope.client.getWorkReason(id, request));
        // An item stopped before its start is over shows no pause yet. Its workflow decides.
        const item = named === undefined && (status === "paused" || retry || STARTING.includes(status));
        const runs = !item && tasks.variant === "known" ? tasks.items.flatMap(({ run }) => run ?? []) : [];
        // A stop can hold up the replacement of a superseded run. Its ID still names that wait.
        const [run, ...others] = runs.filter(
          ({ runId, phase }) =>
            (named === undefined || runId === named) &&
            (phase === "stopping" || phase === "stopped" || (status === "paused" && phase === "superseded")),
        );
        if (!item && !run) return { status: "refused", code: "no_stopped_run" };
        if (others.length)
          return { status: "usage", message: "several runs are stopped; name one of those in status --json" };
        if (revision === undefined) return { status: "refused", code: "request_failed" };
        const outcome = await commands.submit({
          commandId,
          project: scope.project,
          operation: "ResumeWork",
          input: { id, expectedRevision: revision, ...(run && { runId: run.runId }) },
          send: (client, command, { id, expectedRevision, runId }, call) =>
            client.resumeWork(
              id,
              {
                commandId: command,
                schemaId: "urn:factory:work:ResumeWork:1",
                expectedRevision,
                payload: { target: runId === undefined ? { variant: "item" } : { variant: "run", runId } },
              },
              call,
            ),
        });
        if (outcome.status !== "applied") return outcome;
        return {
          ...outcome,
          note: retry
            ? "The factory starts the next try now."
            : `The run goes on as soon as a run slot is free. If the agent had finished this step, its result counts. If not, a new session starts the step from its beginning: the files and commits from before the stop are lost. See how far it is with: ${commandLine(project, "status", id)}`,
        };
      });
    },
  };
}

/** What a wait learns from a look, beside its answer. */
interface Look {
  /** Whether the item is still at work and needs nobody. */
  readonly goesOn: boolean;
  /** The answer with what is read only for the one that is printed. */
  complete(): Promise<Outcome>;
}

/** One look. With `seen` it is one of a wait. */
function readStatus(
  commands: Commands,
  project: string | undefined,
  id: string,
  { json = false, showCosts = false, seen }: { json?: boolean; showCosts?: boolean; seen?: (look: Look) => void } = {},
): Promise<Outcome> {
  return commands.read(project, ["GetWorkStatus"], async (scope, call) => {
    const { client, operations } = scope;
    async function readWork() {
      let observation: TrackerStatus | undefined;
      let actor: TakeoverActor | undefined;
      const work = await client.getWorkStatus(id, {
        ...call,
        onTrackerStatuses: (rows) => {
          if (rows.length === 1) observation = rows[0];
        },
        onTakeoverActors: (rows) => {
          if (rows.length === 1) actor = rows[0];
        },
      });
      return withTrackerStatus(work, observation, actor);
    }
    let work = await readWork();
    let reason: Partial<Reason> = {};
    let untrustedBuildOutput: readonly string[] | undefined;
    let progress: Partial<Progress> = {};
    let review: Partial<Review> = {};
    let reviewHistory: ReviewHistory | undefined;
    // A server from before this read says nothing about reasons.
    if (operations.includes("GetWorkReason")) {
      // The reason names no revision. It belongs to the status only when the item did not move around it.
      for (let tries = 1; ; tries += 1) {
        const before = work;
        const report: { lines?: readonly string[] } = {};
        reason = await client.getWorkReason(id, {
          ...call,
          onEnvironmentFailure(lines) {
            report.lines = lines;
          },
        });
        untrustedBuildOutput = report.lines;
        if (operations.includes("GetWorkProgress")) progress = await client.getWorkProgress(id, call);
        if (operations.includes("GetWorkReview")) review = await client.getWorkReview(id, call);
        if (operations.includes("GetWorkReviewHistory")) reviewHistory = await client.getWorkReviewHistory(id, call);
        work = await readWork();
        // A start that is refused has no transition, so its revision stays and only the status changes.
        if (work.revision === before.revision && work.status === before.status) break;
        if (tries === 3) return { status: "refused", code: "request_failed" };
      }
    }
    if (reason.endReason !== "environment_refused" || work.status !== "cancelled") untrustedBuildOutput = undefined;
    // A resumed writer may be idle while its question is still open. Members can read status alone.
    const talk =
      work.status !== "running" && work.status !== "paused"
        ? undefined
        : operations.includes("GetWriterConversation")
          ? await client.getWriterConversation(id, call).catch((error: unknown) => {
              if (!(error instanceof ApiError)) throw error;
              return null;
            })
          : null;
    const question = talk?.entries.find(
      (entry) => entry.variant === "question" && entry.state === "open" && entry.runId === talk.runId,
    );
    // Null when the conversation could not be read, and undefined when the item can have no question.
    const openQuestion = talk ? question !== undefined : talk;
    let step: string | undefined;
    // An explicit wait also checks steps because an open step ends the wait.
    if (
      (!json || seen) &&
      work.status === "received" &&
      operations.includes("ListHumanSteps") &&
      operations.includes("GetHumanStepDetails")
    ) {
      try {
        const [waiting] = (await client.listHumanSteps({ itemId: work.itemId }, call)).items;
        if (waiting) {
          const details = await client.getHumanStepDetails(waiting.stepId, call);
          if (details.view.waiters.items.some((w) => w.itemId === id && !w.endedAs))
            step = stepText(details, operations.includes("HumanReport"));
        }
      } catch (error) {
        // A wait tries a lost connection again, so it must not end as if there were a step.
        if (seen && !(error instanceof ApiError)) throw error;
        if (!(error instanceof ApiError && error.problem.code === "access_denied"))
          step = "The factory could not check for a step that needs you.";
      }
    }
    const open = work.status === "taken_over" ? [] : (await openApprovals(scope, call))(id);
    // The approval's mark names a spending refusal. The review alone only says that no answer counted.
    let reviewReason: string | undefined;
    const pending = open?.[0];
    if (!json && pending && review.review?.variant === "unanswered" && operations.includes("GetApprovalMark")) {
      const mark = await client.getApprovalMark(pending.approvalId, call).catch(() => null);
      if (mark && mark.scopeDigest === pending.scopeDigest)
        reviewReason =
          mark.mark?.hits.flatMap((hit) => (hit.rule === "missing_review" ? [hit.reason] : [])).join(" ") || undefined;
    }
    const returns = await returnsOf(scope, open?.map(({ approvalId }) => approvalId) ?? [], call);
    const approvals = open?.map((one) => ({ ...one, returns: returns.get(one.approvalId) })) ?? null;
    const runs = operations.includes("GetWorkRuns") ? (await client.getWorkRuns(id, call)).runs : undefined;
    const usage = operations.includes("GetSpend") ? await usageOf(client, id, call) : null;
    const timing: Timing | null = operations.includes("GetWorkTiming") ? await timingOf(client, id, call) : null;
    const deliveryOrder = operations.includes("GetDeliveryOrder")
      ? await client.getDeliveryOrder(call).catch(() => null)
      : null;
    const readExtras = async () => {
      const report =
        showCosts && operations.includes("GetProjectSpend")
          ? await client.getProjectSpend(call).catch(() => null)
          : null;
      const path =
        (showCosts || json) && operations.includes("GetWorkPath")
          ? await client.getWorkPath(id, call).catch(() => null)
          : null;
      const result = path?.earlierChangeResult;
      let earlier: string | undefined;
      if (result?.variant === "applied") earlier = "The finished change was applied.";
      else if (result?.variant === "not_applied")
        earlier = `The finished change was not applied (${result.reason}). The agent began anew.`;
      else if (path?.earlierChange)
        earlier = "Its finished change could not be merged. This one goes on with it if that can be applied.";
      const failedCheck = path?.failedCheck;
      return {
        providerReason: path?.providerReason,
        result,
        earlier,
        failedCheck,
        costs: showCosts ? (report ? statusCosts(report, id) : ["Cost unavailable."]) : [],
      };
    };
    const given =
      work.status === "taken_over"
        ? []
        : operations.includes("GetInbox")
          ? await givenApprovals(client, id, call)
          : null;
    const givenLines = (given ?? []).map(
      ({ approvalId, title, canTakeBack }) =>
        `Approved: ${approvalId} ${JSON.stringify(title)}${canTakeBack ? `. Take it back with: ${commandLine(project, "withdraw", approvalId)}` : ""}`,
    );
    const stalled = notMoving(
      { work, reason, progress, openApprovals: approvals?.length ?? null, openQuestion, step },
      Date.now(),
    );
    const data = {
      ...work,
      ...(stalled && {
        notMoving:
          json && work.status === "received" && progress.waitsFor?.kind !== "workflow_missing" && !approvals?.length
            ? { since: stalled.since }
            : stalled,
      }),
      ...reason,
      ...(untrustedBuildOutput && { untrustedBuildOutput }),
      ...progress,
      ...review,
      ...(reviewHistory && { reviewHistory }),
      openQuestion,
      openQuestionId: talk === null ? null : question?.id,
      ...(runs && { runs }),
      waitingApprovals: approvals?.map(({ approvalId }) => approvalId) ?? null,
      returns: [...returns.values()],
      usage,
      timing,
      deliveryOrder,
      approved: given,
    };
    const told = workText({
      reports: scope.reports,
      work,
      openQuestion,
      step,
      reason,
      progress,
      review,
      reviewHistory,
      reviewReason,
      runs,
      approvals,
      usage,
      timing,
      readable: operations.includes(READ_CHANGE),
      project: step ? scope.project : project,
    });
    const answer = (extras?: Awaited<ReturnType<typeof readExtras>>): Outcome => ({
      status: "ok",
      data: {
        ...data,
        ...(extras?.result && { earlierChangeResult: extras.result }),
        ...(extras?.providerReason && { providerReason: extras.providerReason }),
        ...(extras?.failedCheck && { failedCheck: extras.failedCheck }),
      },
      text: [
        told,
        ...(untrustedBuildOutput
          ? ["Untrusted build output", ...untrustedBuildOutput.map((line) => `  ${quoted(line)}`)]
          : reason.endReason === "environment_refused"
            ? ["Build output unavailable. Check the runner log."]
            : []),
        ...(deliveryOrder ? [deliveryLine(deliveryOrder)] : []),
        ...(extras?.providerReason ? [`Writer: ${extras.providerReason}`] : []),
        ...(extras?.earlier ? [`Earlier try: ${extras.earlier}`] : []),
        ...(extras?.failedCheck ? [failedCheckText(extras.failedCheck)] : []),
        ...(extras?.costs ?? []),
        ...givenLines,
      ].join("\n"),
    });
    seen?.({
      // Null means that it can't be read, which must never look like "nothing waits".
      goesOn:
        ["received", "running", "stopping"].includes(work.status) &&
        !readRoundRetry(reason) &&
        approvals?.length === 0 &&
        openQuestion !== true &&
        openQuestion !== null &&
        step === undefined,
      complete: async () => answer(await readExtras()),
    });
    return answer(seen ? undefined : await readExtras());
  });
}

/** A ticket's key. The factory's own item IDs begin with a small letter. */
const TICKET_KEY = /^[A-Z][A-Z0-9]*-[1-9][0-9]*$/;

/** The newest item of the ticket, as `data.itemId` of an `ok` outcome. */
function findItem(commands: Commands, project: string | undefined, key: string): Promise<Outcome> {
  return commands.read(project, ["ListWork"], async ({ client }, call) => {
    const itemId = await itemOfTicket(client, key, call);
    if (itemId !== undefined) return { status: "ok", data: { itemId }, text: "" };
    const sentence = `No work on this ticket was started in this project. See the tickets with: ${commandLine(project, "queue")}`;
    return { status: "refused", code: "ticket_not_started", sentence };
  });
}

function cancelVerb(commands: Commands): Verb {
  return {
    name: "cancel",
    summary:
      'End the work on <item> for good: cancel <item> ["<reason>"] [--revision <id>]. Without --revision, use the latest revision.',
    options: { ...commandOption, revision: { type: "string" } },
    async run({ args, options, project, show }) {
      const [id, reason] = args;
      const commandId = options["command-id"] ?? randomUUID();
      const seen = options.revision;
      if (
        args.length < 1 ||
        args.length > 2 ||
        !id ||
        !ID.test(id) ||
        reason === "" ||
        typeof commandId !== "string" ||
        (seen !== undefined && (typeof seen !== "string" || !ID.test(seen)))
      )
        return {
          status: "usage",
          message: `use ${PROGRAM} cancel <item> ["<reason>"] [--revision <id>] [--command-id <id>]`,
        };
      return commands.read(project, ["GetWorkStatus", "CancelWork", "GetCommand"], async (scope, request) => {
        const revision = seen ?? (await scope.client.getWorkStatus(id, request)).revision;
        if (revision === undefined) return { status: "refused", code: "request_failed" };
        const outcome = await commands.submit({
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
        if (outcome.status === "declined" && outcome.reason === "workflow_missing")
          return { ...outcome, recoveryCommand: missingWorkflowCommand(scope.project, id, revision) };
        if ((outcome.status === "declined" || outcome.status === "refused") && outcome.code === "stale_revision") {
          const current = await readStatus(commands, scope.project, id);
          const why = "The item has changed since you saw it. Nothing was cancelled.";
          show(
            current.status === "ok"
              ? [`${why} This is how it is now:`, ...current.text.split("\n")]
              : [`${why} The current status is unavailable.`],
          );
        }
        return outcome;
      });
    },
  };
}

type KeptConversation = { program: "claude" | "codex"; id: string };

function resumeIn(path: string, { program, id }: KeptConversation) {
  return resumeTakenOverConversation(path, program, id);
}

export type OfflineTakeover = (
  itemId: string,
  commandId: string,
  project: string | undefined,
) => Promise<
  | {
      project: string;
      folders: readonly {
        path: string;
        transcripts?: string;
        conversation?: KeptConversation;
      }[];
      unavailableChanges?: readonly { runId: string; revision: string }[];
    }
  | { problem: string }
  | undefined
>;

function onlineTakeOverVerb(commands: Commands): Verb {
  return {
    name: "take-over",
    summary: "Take over <item> and show any kept work. For an owner's login, ask before cancelling running work.",
    options: commandOption,
    async run(call) {
      const { args, options, project, terminal, ask } = call;
      const [id] = args;
      const commandId = options["command-id"] ?? randomUUID();
      if (args.length !== 1 || !id || !ID.test(id) || typeof commandId !== "string" || !ID.test(commandId))
        return { status: "usage", message: `use ${PROGRAM} take-over <item> [--command-id <id>]` };
      const outcome = await commands.read(project, ["TakeOverWork", "GetCommand"], async (scope, request) => {
        const delegated = !scope.operations.includes("CancelWork");
        let work = delegated ? undefined : await scope.client.getWorkStatus(id, request);
        if (work && !endWord(work) && work.status !== "stopping") {
          if (!work.revision)
            return {
              status: "refused",
              code: "request_failed",
              sentence: "The item's revision is unknown. Nothing was changed.",
            };
          const question =
            "The factory will stop the running agent and cancel the item. Only a stopped agent's unfinished work is kept in a folder. Type yes to take over:";
          if (!terminal || (await ask(question)) !== "yes")
            return {
              status: "refused",
              code: "takeover_not_confirmed",
              sentence: terminal
                ? "Nothing was changed. To take over, type yes at a terminal."
                : `Nothing was changed. ${TAKEOVER_GRANT}`,
            };
          const cancelled = await cancelVerb(commands).run({
            ...call,
            project: scope.project,
            options: { revision: work.revision },
          });
          if (cancelled.status !== "applied" && cancelled.status !== "pending" && cancelled.status !== "unknown")
            return cancelled;
        }

        // A refusal is final for its command ID. Wait on the item before sending the takeover.
        const clock = commands.clock ?? { now: () => performance.now(), pause };
        const waitMs = 60_000;
        const end = clock.now() + waitMs;
        while (work && !endWord(work)) {
          await clock.pause(1000);
          const timeoutMs = Math.ceil(end - clock.now());
          const current =
            timeoutMs > 0 && (await scope.client.getWorkStatus(id, { ...request, timeoutMs }).catch(() => undefined));
          if (!current) {
            const retry = commandLine(scope.project, "take-over", id, "--command-id", commandId);
            return {
              status: "refused",
              code: timeoutMs > 0 ? "request_failed" : "takeover_requires_end",
              sentence: `The takeover was not recorded yet. Try again with ${retry}`,
            };
          }
          work = current;
        }
        if (work?.status === "delivered" || work?.status === "closed")
          return { status: "refused", code: "takeover_requires_end", sentence: reasonText("takeover_requires_end") };

        const lines: string[] = [];
        let takeover: TakeoverDetails | undefined;
        const onTakeoverDetails = (details: TakeoverDetails) => {
          takeover = details;
        };
        const onKeptFolder: CallOptions["onKeptFolder"] = (path, until, conversation) => {
          if (!conversation) {
            lines.push(`Work kept until ${until} in ${path}. The conversation can't be continued here.`);
            return;
          }
          lines.push(`Work kept until ${until}.`, resumeIn(path, conversation));
        };

        // A receipt lookup carries no handoff. Replay the POST with the same ID after it settles.
        const retry = delegated
          ? commandLine(scope.project, "take-over", id, "--command-id", commandId, ...(options.json ? ["--json"] : []))
          : undefined;
        for (let retries = 3; ; retries--) {
          const outcome = await commands.submit({
            commandId,
            project: scope.project,
            operation: "TakeOverWork",
            ...(delegated && { dispositionMs: waitMs }),
            input: { id },
            send: (client, commandId, { id }, call) =>
              client.takeOverWork(
                id,
                { commandId, schemaId: "urn:factory:work:TakeOverWork:1", payload: {} },
                { ...call, onKeptFolder, onTakeoverDetails },
              ),
          });
          if (delegated && outcome.status === "declined" && outcome.reason === "takeover_requires_end") {
            return {
              ...outcome,
              sentence:
                "The item cannot be taken over in its current state. If it is still stopping, wait for it to end and retry with a new command ID.",
            };
          }
          if (delegated && outcome.status === "declined" && outcome.code === "stale_revision") {
            return { ...outcome, sentence: "The item changed before it could stop. Retry with a new command ID." };
          }
          if (retry && (outcome.status === "pending" || outcome.status === "unknown")) return { ...outcome, retry };
          if (outcome.status !== "applied") return outcome;
          if (takeover && (takeover.folders.length || !retries)) {
            const { actor, at, folders, branch, pullRequest, review } = takeover;
            return {
              ...outcome,
              note:
                actor.kind === "agent" ? `Taken over by ${actor.name} at ${at}.` : `Taken over by the owner at ${at}.`,
              takeover,
              lines: [
                ...(branch ? [`Branch: ${quoted(branch)}`] : []),
                ...(pullRequest.variant === "known"
                  ? [`Pull request: ${quoted(pullRequest.url ?? `${pullRequest.repository} #${pullRequest.number}`)}`]
                  : []),
                ...(review ? reviewLines(review) : []),
                ...folders.flatMap(({ path, until, resumeCommand }) => [
                  `Work kept until ${until} in ${quoted(path)}.`,
                  ...(resumeCommand ? [resumeCommand] : []),
                ]),
              ],
            };
          }
          if (lines.length) return { ...outcome, note: "Taken over.", lines };
          if (!retries) {
            return {
              ...outcome,
              note: delegated
                ? TAKEOVER_DETAILS_UNAVAILABLE
                : "The takeover was recorded. No kept folder is available.",
            };
          }
          await clock.pause(1000);
        }
      });
      if (
        outcome.status === "refused" &&
        (outcome.code === "access_denied" ||
          outcome.code === "unauthenticated" ||
          outcome.code === "operation_unavailable" ||
          outcome.code === "client_unconfigured")
      )
        return { ...outcome, sentence: TAKEOVER_GRANT };
      return outcome;
    },
  };
}

function takeOverVerb(commands: Commands, offlineTakeover?: OfflineTakeover): Verb {
  const verb = onlineTakeOverVerb(commands);
  if (!offlineTakeover) return verb;
  return {
    ...verb,
    async run(call) {
      const online = await verb.run(call);
      if (online.status !== "refused" || online.code !== "api_unreachable") return online;
      const { project, terminal, ask, options } = call;
      const [id] = call.args;
      const commandId = options["command-id"] ?? randomUUID();
      if (!id || typeof commandId !== "string") return online;
      if (
        !terminal ||
        (await ask("Take over this item from the stopped local factory? Type yes to continue:")) !== "yes"
      )
        return {
          status: "refused",
          code: "takeover_not_confirmed",
          sentence: "Nothing was changed. To take over the stopped local factory's work, type yes at a terminal.",
        };
      const answer = await offlineTakeover(id, commandId, project);
      if (!answer) return online;
      if ("problem" in answer) return { status: "refused", code: "offline_takeover", sentence: answer.problem };
      return {
        status: "applied",
        commandId,
        project: answer.project,
        result: { kind: "item", id },
        note: "Taken over.",
        lines: [
          ...answer.folders.flatMap(({ path, conversation, transcripts }) => {
            const logs = transcripts ? [`Transcripts copied to ${transcripts}.`] : [];
            if (!conversation) return [`Work copied to ${path}. This conversation has no resume command.`, ...logs];
            return [`Work copied to ${path}.`, resumeIn(path, conversation), ...logs];
          }),
          ...(answer.unavailableChanges ?? []).map(
            ({ runId, revision }) =>
              `Finished change ${revision} from run ${runId} is unavailable because its saved Git mirror is missing.`,
          ),
        ],
      };
    },
  };
}

export function terminalVerbs(commands: Commands, offlineTakeover?: OfflineTakeover): readonly Verb[] {
  async function showStatus(itemId: string, project: string | undefined, json: boolean, seconds?: number) {
    const shown = { json, showCosts: !json };
    if (seconds === undefined) return readStatus(commands, project, itemId, shown);
    let last: Look | undefined;
    const seen = (look: Look) => {
      last = look;
    };
    const outcome = await lookUntil(
      () => readStatus(commands, project, itemId, { ...shown, seen }),
      seconds,
      () => last?.goesOn === true,
      commands.clock,
    );
    return outcome.status === "ok" && last ? last.complete() : outcome;
  }
  const start = startVerb(commands);
  return [
    ticketVerb(commands),
    {
      ...start,
      summary: `${start.summary} With --wait <seconds>, show the item's status after starting.`,
      options: { ...start.options, wait: { type: "string" } },
      async run(call) {
        const seconds = waitSeconds(call.options.wait);
        if (call.options.wait !== undefined && seconds === undefined)
          return { status: "usage", message: `Use --wait with 1 to ${MAX_WAIT_SECONDS} seconds.` };
        const outcome = await start.run(call);
        if (outcome.status !== "applied") return outcome;
        if (seconds === undefined) {
          const status = commandLine(outcome.project, "ticket", "status", outcome.result.id);
          if (!call.options.json) call.show([`The project may still be preparing. Check with ${status}`]);
          return outcome;
        }
        call.show([`Applied: ${outcome.commandId} (${outcome.project}). Item: ${outcome.result.id}.`]);
        return showStatus(outcome.result.id, outcome.project, call.options.json === true, seconds);
      },
    },
    listVerb(commands),
    stepsVerb(commands),
    {
      name: "status",
      summary:
        "Show progress on <item>, or on the newest item of a ticket's key. With --wait <seconds> it looks until a retry is scheduled, the item needs somebody, it ends or the time is over.",
      usage: "<item|ticket> [--wait <seconds>] [--json]",
      options: { wait: { type: "string" } },
      run: async ({ args, project, options }) => {
        const [id] = args;
        const seconds = waitSeconds(options.wait);
        const wrongWait = options.wait !== undefined && seconds === undefined;
        if (args.length !== 1 || id === undefined || !ID.test(id) || wrongWait)
          return {
            status: "usage",
            message: `use ${PROGRAM} status <item|ticket> [--wait <1 to ${MAX_WAIT_SECONDS} seconds>]`,
          };
        let itemId = id;
        if (TICKET_KEY.test(id)) {
          const found = await findItem(commands, project, id);
          if (found.status !== "ok") return found;
          ({ itemId } = found.data as { itemId: string });
        }
        return showStatus(itemId, project, options.json === true, seconds);
      },
    },
    talkVerb(commands),
    steerVerb(commands),
    answerVerb(commands),
    openVerb(commands),
    stopVerb(commands),
    resumeVerb(commands),
    cancelVerb(commands),
    takeOverVerb(commands, offlineTakeover),
    diffVerb(commands),
    resultVerb(commands),
    directionVerb(commands),
    handoffsVerb(commands, async (project, id) => {
      if (!TICKET_KEY.test(id)) return { itemId: id };
      const found = await findItem(commands, project, id);
      return found.status === "ok" ? (found.data as { itemId: string }) : { refused: found };
    }),
    suggestionsVerb(commands),
    decisionVerb(commands, "approve"),
    decisionVerb(commands, "reject"),
    sendBackVerb(commands),
    withdrawVerb(commands),
  ];
}
