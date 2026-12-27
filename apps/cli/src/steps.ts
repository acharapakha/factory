import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { commandLine, PROGRAM } from "./program.ts";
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

export function stepText({ view, latestNotice }: Step) {
  const { stepId, state, instructions, nextCheckAt, lastObservation } = view;
  if (state === "cancelled") return `Step ${stepId} was cancelled.`;
  if (state === "done") return `Step ${stepId} is done. Read access confirmed.`;
  if (state === "preparing") return `Checking GitHub access for step ${stepId}.`;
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
    environment.workingDirectory,
    ...actions.map((action) => (action.variant === "command" ? action.text : `${action.what} ${action.url}`)),
    ...success,
    ...failureModes.map((f) => `${f.symptom}: ${f.meaning} ${f.next}`),
    reportBack,
  ].join("\n");
}

export function stepsVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "steps",
    summary: "List open steps with steps list or read one with steps show <step>.",
    async run({ args, project }) {
      const [action, id] = args;
      if (action === "list" && args.length === 1)
        return commands.read(project, ["ListHumanSteps"], async (scope, call) => {
          const data = await scope.client.listHumanSteps({}, call);
          const text = data.items
            .map((step) => `${step.goal}\n${commandLine(scope.project, "steps", "show", step.stepId)}`)
            .join("\n");
          return { status: "ok", data, text: text || "No open steps." };
        });
      if (action === "show" && args.length === 2 && id && ID.test(id))
        return commands.read(project, ["GetHumanStepDetails"], async (scope, call) => {
          const data = await scope.client.getHumanStepDetails(id, call);
          const waiter = data.view.waiters.items.find((w) => !w.endedAs);
          const cancel = waiter ? `\nRequest cancellation: ${commandLine(scope.project, "cancel", waiter.itemId)}` : "";
          return { status: "ok", data, text: stepText(data) + cancel };
        });
      return { status: "usage", message: `use ${PROGRAM} steps list or ${PROGRAM} steps show <step>` };
    },
  };
}
