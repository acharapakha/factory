import { randomUUID } from "node:crypto";
import { ApiError, type StepUpOptions } from "@acharapakha/factory-contracts/sdk";
import { approvalCard } from "./approval-card.ts";
import type { Client, createCommands } from "./commands.ts";
import type { Outcome, Verb } from "./index.ts";
import { startVerb } from "./intake.ts";
import { ID } from "./receipt-store.ts";

type Commands = ReturnType<typeof createCommands>;
type Work = Awaited<ReturnType<Client["getWorkStatus"]>>;

const stateLabel = (state: string) => (state === "unknown" ? "Unknown" : state);

function workText(work: Work): string {
  const { itemId, status, stage, tasks, openSteers, spend } = work;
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
    `Stage: ${stage ? `${stage.stageId} (${stateLabel(stage.state)}, traversal ${stage.traversalSeq})` : "Unknown"}`,
    ...taskLines,
    `Open steers: ${openSteers.variant === "unknown" ? "Unknown" : openSteers.items.length + openSteers.omitted}`,
    `Spend: ${
      spend.variant === "unknown"
        ? "Unknown"
        : spend.totalsByCurrency
            .map(({ total, measurementQuality }) => `${total.amount} ${total.currency} (${measurementQuality})`)
            .join(", ") || "Zero measured spend"
    }`,
  ].join("\n");
}

function decisionVerb(commands: Commands, name: "approve" | "reject"): Verb {
  const reject = name === "reject";
  const operation = "SubmitApprovalDecision";
  return {
    name,
    summary: reject ? 'Reject <approval> "<reason>".' : "Review and approve <approval> at a terminal.",
    options: { "command-id": { type: "string" } },
    async run({ args, options, project, show, requireHiddenInput, askHidden, ask }) {
      const [id, note] = args;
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
            ? 'use factory reject <approval> "<reason>" [--command-id <id>]'
            : "use factory approve <approval> [--command-id <id>]",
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
        const card = approvalCard(view);
        show(card.lines);
        if (view.state !== "pending") return { status: "refused", code: "approval_closed" };
        if (!view.actions.some(({ operationId }) => operationId === operation) || (!reject && !card.reviewable))
          return { status: "refused", code: "approval_unavailable" };

        const payload = reject
          ? ({ expectedDigest, decision: "deny", note: note ?? "" } as const)
          : ({ expectedDigest, decision: "approve" } as const);
        const refresh = async (outcome: Outcome): Promise<Outcome> => {
          if ((outcome.status !== "declined" && outcome.status !== "refused") || outcome.code !== "stale_revision")
            return outcome;
          try {
            const updated = await scope.client.getApproval(id, call);
            show(["Approval changed. Current state:", ...approvalCard(updated).lines]);
          } catch {
            show(["Approval changed. The current request is unavailable."]);
          }
          return outcome;
        };

        let stepUp: StepUpOptions["stepUp"] | undefined;
        if (!reject && view.stepUpRequired) {
          if (["IssueApprovalChallenge", "GetApprovalChallenge"].some((op) => !scope.operations.includes(op)))
            return { status: "refused", code: "operation_unavailable" };
          requireHiddenInput();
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
          const challenge = await scope.client.getApprovalChallenge(id, call).catch((error: unknown) => {
            if (error instanceof ApiError && error.problem.code === "access_denied") return undefined;
            throw error;
          });
          if (challenge?.state !== "issued" || Date.parse(challenge.expiresAt) <= Date.now())
            return { status: "refused", code: "approval_challenge_unavailable" };
          const proof = await askHidden("One-time approval code:");
          if (!/^[!-~]{1,256}$/.test(proof) || proof.includes(","))
            return { status: "refused", code: "approval_code_refused" };
          stepUp = { challengeId: challenge.challengeId, proof };
        } else if (!reject && (await ask("Type yes to approve this digest:")) !== "yes") {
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
          if (["invalid_request", "invalid_code"].includes(outcome.code))
            return { ...outcome, code: "approval_code_refused" };
          if (["access_denied", "step_up_unavailable"].includes(outcome.code))
            return { ...outcome, code: "approval_challenge_unavailable" };
        }
        return refresh(outcome);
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
          return { status: "usage", message: "use factory status <item>" };
        return commands.read(project, ["GetWorkStatus"], async ({ client }, call) => {
          const data = await client.getWorkStatus(id, call);
          return { status: "ok", data, text: workText(data) };
        });
      },
    },
    decisionVerb(commands, "approve"),
    decisionVerb(commands, "reject"),
  ];
}
