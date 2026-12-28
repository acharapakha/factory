import { randomUUID } from "node:crypto";
import { PROGRAM, quoted, reasonText } from "@acharapakha/factory-contracts/words";
import type { Client, createCommands } from "./commands.ts";
import type { Verb } from "./index.ts";
import { type LastTry, lastTry } from "./last-try.ts";
import { ticketPreviewRefusal } from "./preview-refusal.ts";
import { DIGEST, ID } from "./receipt-store.ts";
import { ticketCommands } from "./ticket-commands.ts";

type Preview = Awaited<ReturnType<Client["getTicket"]>>;

export function ticketBody(answer: Extract<Preview["answer"], { variant: "ticket" }>): string[] {
  return [
    `Title: ${quoted(answer.title)}`,
    `Description: ${quoted(answer.description)}`,
    ...answer.comments.map((body, index) => `Comment ${index + 1}: ${quoted(body)}`),
  ];
}

function commandLines({ run, rest }: ReturnType<typeof ticketCommands>): string[] {
  if (!run.length && !rest.length)
    return [
      "The factory will run no command of this ticket. It takes commands in backticks in a checkbox (- [ ]) that start with pnpm or node --test.",
    ];
  const listed = (heading: string, commands: string[]) =>
    commands.length ? [heading, ...commands.map((command) => `  ${quoted(command)}`)] : [];
  return [
    ...listed("The factory will run these commands of the ticket on the finished commit:", run),
    ...listed(
      "The factory won't run these, because it runs at most 20 commands of up to 1,000 characters without control characters. So the change will count as critical:",
      rest,
    ),
  ];
}

function lines({ projectId, key, answer }: Preview, before: LastTry["lines"] = []): string[] {
  if (answer.variant === "refusal") return [ticketPreviewRefusal(answer.reason)];
  return [
    `Ticket ${key} (${projectId}). Untrusted text from the tracker:`,
    ...ticketBody(answer),
    ...before,
    ...commandLines(ticketCommands(answer.description)),
    `Digest: ${answer.revision}`,
  ];
}

/** Shows a ticket as a start would use it. The digest at its end is what `start --seen` takes. */
export function ticketVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "ticket",
    summary: "Read <ticket> as the factory would start it, with the digest for start --seen.",
    async run({ args, project }) {
      const [key] = args;
      if (args.length !== 1 || !key || !ID.test(key))
        return { status: "usage", message: `use ${PROGRAM} ticket <ticket>` };
      const outcome = await commands.read(project, ["GetTicket"], async ({ client, operations }, call) => {
        const preview = await client.getTicket(key, call);
        if (preview.answer.variant === "refusal")
          return { status: "refused", code: preview.answer.reason, ticketPreview: true };
        const { run, rest } = ticketCommands(preview.answer.description);
        const last = await lastTry(client, operations, preview.key, project, call);
        const data = {
          ...preview,
          commands: run,
          ...(rest.length && { commandsNotRun: rest }),
          ...(last.data && { lastTry: last.data }),
        };
        return { status: "ok", data, text: lines(preview, last.lines).join("\n") };
      });
      if (outcome.status !== "refused" || outcome.code !== "quarantined") return outcome;
      const sentence =
        "The ticket or a comment holds something that looks like a login or a private value, so a chat login can't read it. The owner can remove it in the tracker.";
      return { ...outcome, sentence };
    },
  };
}

export function startVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "start",
    summary: "Start work on <ticket>. With --seen <digest>, use that revision without asking.",
    options: { "work-type": { type: "string" }, "command-id": { type: "string" }, seen: { type: "string" } },
    async run({ args, options, project, terminal, ask, show }) {
      const [ticketRef] = args;
      const commandId = options["command-id"] ?? randomUUID();
      const workType = options["work-type"];
      const { seen } = options;
      if (
        args.length !== 1 ||
        !ticketRef ||
        !ID.test(ticketRef) ||
        typeof commandId !== "string" ||
        !ID.test(commandId) ||
        (seen !== undefined && (typeof seen !== "string" || !DIGEST.test(seen)))
      ) {
        return {
          status: "usage",
          message: `use ${PROGRAM} start <ticket> [--work-type <type>] [--command-id <id>] [--seen <digest>]`,
        };
      }
      if (terminal && seen === undefined && options["command-id"] !== undefined) {
        const outcome = await commands.lookup(commandId, project);
        if (outcome.status !== "unknown" || !outcome.unsent) return outcome;
      }
      return commands.read(project, ["SubmitIntake", "GetCommand"], async (scope, call) => {
        const confirm = seen === undefined && terminal && scope.operations.includes("GetTicket");
        let preview = confirm ? await scope.client.getTicket(ticketRef, call) : undefined;
        let id = commandId;
        let last: LastTry | undefined;
        for (;;) {
          let revision = seen;
          if (preview) {
            if (preview.answer.variant === "refusal")
              return { status: "refused", code: preview.answer.reason, ticketPreview: true };
            last ??= await lastTry(scope.client, scope.operations, preview.key, project, call);
            show(lines(preview, last.lines));
            if ((await ask("Type yes to start this ticket:")) !== "yes")
              return { status: "refused", code: "start_cancelled" };
            revision = preview.answer.revision;
          }
          const outcome = await commands.submit({
            commandId: id,
            project: scope.project,
            operation: "SubmitIntake",
            input: {
              ticketRef,
              ...(typeof workType === "string" && { workType }),
              ...(revision && { expectedRevision: revision }),
            },
            send: (client, commandId, { expectedRevision, ...payload }, request) =>
              client.submitIntake(
                {
                  commandId,
                  schemaId: "urn:factory:intake:SubmitIntake:1",
                  payload,
                  ...(expectedRevision && { expectedRevision }),
                },
                request,
              ),
          });
          if (outcome.status === "applied" && outcome.result.kind === "running_item")
            return {
              ...outcome,
              note: `This ticket is already at work as item ${outcome.result.id}. Nothing new was started.`,
            };
          if (outcome.status !== "declined" || outcome.code !== "stale_revision") return outcome;

          preview = await scope.client.getTicket(ticketRef, call).catch(() => undefined);
          if (!preview) {
            show(["The current ticket is unavailable."]);
            return outcome;
          }
          if (!confirm || options["command-id"] !== undefined || preview.answer.variant === "refusal") {
            show(["This is how the ticket reads now:", ...lines(preview, last?.lines)]);
            return outcome;
          }
          show([reasonText("ticket_changed"), "This is how it reads now:"]);
          id = randomUUID();
        }
      });
    },
  };
}
