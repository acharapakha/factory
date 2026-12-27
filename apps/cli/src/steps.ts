import { randomUUID } from "node:crypto";
import { commandLine, PROGRAM } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { ID } from "./receipt-store.ts";

type Step = Awaited<ReturnType<Client["getHumanStepDetails"]>>;

function diagnosis(check: Step["view"]["lastObservation"]) {
  switch (check?.variant) {
    case "met":
      return "Read access confirmed.";
    case "unavailable":
      return "GitHub could not be checked. Current access is unknown.";
    case "not_found":
      return "The repository is missing or inaccessible.";
    case "unmet":
      return check.diagnosis
        .map(({ code }) => {
          switch (code) {
            case "repository_not_accessible":
              return "The repository is missing or inaccessible.";
            case "oauth_token_rejected":
              return "The configured GitHub login could not be used.";
            default:
              return "The account lacks read access.";
          }
        })
        .join(" ");
    default:
      return "Checking GitHub access.";
  }
}

export function stepText(step: Step, canReport: boolean) {
  const { stepId, projectId } = step.view;
  const lines = [instructionsText(step)];
  if (canReport && step.view.state === "with_human" && step.view.lastObservation?.variant !== "met")
    lines.push(
      "You can report done, failed or unsure. Only a check can confirm access.",
      commandLine(projectId, "steps", "report", stepId, "done", "--revision", step.revision),
    );
  return [...lines, ...history(step.view)].join("\n");
}

function history({ projectId, stepId, reports }: Step["view"]) {
  const lines: string[] = [];
  for (const { outcome, disposition, receivedAt } of reports.items)
    lines.push(`Report at ${receivedAt}: ${outcome} (${disposition}).`);
  if (reports.nextCursor) lines.push(commandLine(projectId, "steps", "show", stepId, "--after", reports.nextCursor));
  return lines;
}

function instructionsText({ view, latestNotice }: Step) {
  const { stepId, state, instructions, nextCheckAt, lastObservation } = view;
  if (state === "cancelled") return `Step ${stepId} was cancelled.`;
  if (state === "done") return `Step ${stepId} is done. Read access confirmed.`;
  if (state === "preparing") return `Checking GitHub access for step ${stepId}.`;
  const statusLines = [
    ...(latestNotice ? [`Last notice: ${latestNotice.notice} at ${latestNotice.sentAt}`] : []),
    ...(lastObservation ? [diagnosis(lastObservation)] : []),
    ...(nextCheckAt ? [`Next check: ${nextCheckAt}`] : []),
  ];
  if (state === "reported")
    return [`Report received for step ${stepId}. Checking GitHub access next.`, ...statusLines].join("\n");
  if (state === "verifying") return [`Checking GitHub access for step ${stepId}.`, ...statusLines].join("\n");
  const lines = [
    `Step ${stepId}`,
    ...(latestNotice ? [`Last notice: ${latestNotice.notice} at ${latestNotice.sentAt}`] : []),
    diagnosis(lastObservation),
    ...(nextCheckAt ? [`Next check: ${nextCheckAt}`] : []),
  ];
  if (!instructions || lastObservation?.variant === "met") return lines.join("\n");
  const { goal, agentReason, whyHuman, environment, actions, success, failureModes, reportBack } = instructions;
  return [
    goal,
    agentReason,
    whyHuman,
    ...lines,
    ...(environment.workingDirectory ? [environment.workingDirectory] : []),
    ...actions.map((action) => (action.variant === "command" ? action.text : `${action.what} ${action.url}`)),
    ...success,
    ...failureModes.map((f) => `${f.symptom}: ${f.meaning} ${f.next}`),
    reportBack,
  ].join("\n");
}

export function stepsVerb(commands: ReturnType<typeof createCommands>): Verb {
  const usage =
    "steps list, steps show <step> or steps report <step> done|failed|unsure [--revision <id>] [--command-id <id>]";
  return {
    name: "steps",
    summary: `Use ${usage}.`,
    options: { after: { type: "string" }, revision: { type: "string" }, "command-id": { type: "string" } },
    async run({ args, project, options }) {
      const [action, id, outcome] = args;
      const cursor = options.after;
      const seen = options.revision;
      const command = options["command-id"];
      if (
        action === "report" &&
        cursor === undefined &&
        (seen === undefined || (typeof seen === "string" && ID.test(seen))) &&
        (command === undefined || (typeof command === "string" && ID.test(command))) &&
        args.length === 3 &&
        id &&
        ID.test(id) &&
        (outcome === "done" || outcome === "failed" || outcome === "unsure")
      )
        return commands.read(project, ["GetHumanStepDetails", "HumanReport"], async (scope, call) => {
          let step: Step | undefined;
          let revision: string;
          if (seen === undefined) {
            step = await scope.client.getHumanStepDetails(id, call);
            revision = step.revision;
          } else {
            revision = seen;
          }
          const result = await commands.submit({
            project: scope.project,
            operation: "HumanReport",
            commandId: command ?? randomUUID(),
            input: { stepId: id, expectedRevision: revision, outcome } as const,
            send: (client, commandId, input, request) =>
              client.humanReport(
                input.stepId,
                {
                  commandId,
                  schemaId: "urn:factory:human-desk:HumanReportRequest:1",
                  expectedRevision: input.expectedRevision,
                  payload: { commandId, outcome: input.outcome },
                },
                request,
              ),
          });
          if (result.status === "unknown")
            return {
              ...result,
              retry: commandLine(
                scope.project,
                "steps",
                "report",
                id,
                outcome,
                "--revision",
                revision,
                "--command-id",
                result.commandId,
              ),
            };
          const show = commandLine(scope.project, "steps", "show", id);
          if (result.status === "refused" && result.code === "stale_revision") return { ...result, refreshStep: show };
          const closed = step?.view.state === "done" || step?.view.state === "cancelled" ? step.view.state : undefined;
          return result.status === "applied"
            ? {
                ...result,
                note: closed
                  ? `Report recorded. The step was already ${closed}.`
                  : `Report recorded. See the latest check with ${show}`,
              }
            : result;
        });
      if (seen !== undefined || command !== undefined) return { status: "usage", message: `use ${PROGRAM} ${usage}` };
      if (action === "list" && args.length === 1 && cursor === undefined)
        return commands.read(project, ["ListHumanSteps"], async (scope, call) => {
          const data = await scope.client.listHumanSteps({}, call);
          const text = data.items
            .map((step) => `${step.goal}\n${commandLine(scope.project, "steps", "show", step.stepId)}`)
            .join("\n");
          return { status: "ok", data, text: text || "No open steps." };
        });
      if (
        action === "show" &&
        args.length === 2 &&
        id &&
        ID.test(id) &&
        (cursor === undefined || (typeof cursor === "string" && /^[1-9][0-9]{0,15}$/.test(cursor)))
      )
        return commands.read(project, [cursor ? "GetHumanStep" : "GetHumanStepDetails"], async (scope, call) => {
          if (cursor) {
            const data = await scope.client.getHumanStep(id, { cursor }, call);
            return { status: "ok", data, text: history(data).join("\n") || "No older reports." };
          }
          const data = await scope.client.getHumanStepDetails(id, call);
          const waiter = data.view.waiters.items.find((w) => !w.endedAs);
          const cancel = waiter ? `\nRequest cancellation: ${commandLine(scope.project, "cancel", waiter.itemId)}` : "";
          return { status: "ok", data, text: stepText(data, scope.operations.includes("HumanReport")) + cancel };
        });
      return {
        status: "usage",
        message: `use ${PROGRAM} ${usage}`,
      };
    },
  };
}
