import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { parseArgs } from "node:util";
import { commandLine, PROGRAM, reasonText } from "@acharapakha/factory-contracts/words";
import { InputCancelled, NoTerminal } from "./input-errors.ts";
import { ticketPreviewRefusal } from "./preview-refusal.ts";
import { refusalMessage } from "./refusal-message.ts";

export interface Io {
  readonly input: Readable & {
    readonly isTTY?: boolean;
    readonly isRaw?: boolean;
    setRawMode?(enabled: boolean): void;
  };
  readonly out: Writable;
  readonly err: Writable;
}

/** How a verb ended. The registry prints the declared fields, nothing else, and picks the exit code. */
export type Outcome =
  | {
      readonly status: "ok";
      readonly data: object;
      readonly text: string;
      /** The text is long and is read in a pager, which may be closed before the end. */
      readonly pager?: boolean;
    }
  | {
      readonly status: "applied";
      readonly commandId: string;
      readonly project: string;
      readonly result: { readonly kind: string; readonly id: string };
      /** Said instead of naming the result: what happens now, or that the command came to something else than asked. */
      readonly note?: string;
      readonly lines?: readonly string[];
      readonly takeover?: import("@acharapakha/factory-contracts/words").TakeoverDetails;
    }
  | {
      readonly status: "declined";
      readonly code: string;
      readonly commandId: string;
      /** The exact reason, as a code. */
      readonly reason?: string | undefined;
      readonly sentence?: string;
      readonly recoveryCommand?: string;
    }
  | {
      readonly status: "refused";
      readonly code: string;
      /** This program's own words instead of those for the code, when they name what was refused. Never the server's. */
      readonly sentence?: string;
      readonly ticketPreview?: true;
      readonly refreshStep?: string;
      readonly commandId?: string;
      readonly projects?: readonly string[] | undefined;
      /** Scheme, host and port of the API, for `api_unreachable`. */
      readonly origin?: string;
    }
  | { readonly status: "usage"; readonly message: string }
  | { readonly status: "pending"; readonly commandId: string; readonly retry?: string }
  /** A request for a project. It is no command, so only its own ID finds it again. */
  | {
      readonly status: "project_request";
      readonly state: "pending" | "unknown";
      readonly requestId: string;
      readonly message: string;
      readonly project?: object;
      /** A change of a project. The revision it was asked against is gone soon, so it can't be asked for again. */
      readonly change?: boolean;
    }
  | {
      readonly status: "unknown";
      readonly commandId: string;
      /** This computer has no record of sending the command to this API. */
      readonly unsent?: boolean;
      readonly retry?: string;
    };

export interface Verb {
  readonly name: string;
  readonly summary: string;
  /** Argument syntax for a command that does not take the usual options. */
  readonly usage?: string;
  readonly options?: Readonly<Record<string, { readonly type: "string" | "boolean"; readonly multiple?: boolean }>>;
  run(call: {
    readonly args: readonly string[];
    readonly options: Readonly<Record<string, unknown>>;
    /** The project named with --project, checked for shape only: not that it exists or may be used. */
    readonly project: string | undefined;
    readonly terminal: boolean;
    /**
     * The line a person types, shown as typed: never ask for a secret with it.
     * Without a terminal the command ends as wrong usage, reading nothing.
     */
    ask(question: string): Promise<string>;
    requireHiddenInput(): void;
    askHidden(question: string): Promise<string>;
    show(lines: readonly string[], data?: Readonly<Record<string, unknown>>): void;
  }): Promise<Outcome>;
}

const EXIT = {
  ok: 0,
  applied: 0,
  refused: 1,
  declined: 1,
  usage: 2,
  pending: 3,
  unknown: 3,
  project_request: 3,
} as const;

/** Options every command takes, before the verb or after it. */
const GLOBALS = {
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  project: { type: "string" },
} as const;

/** The shape of a project ID in the wire contracts. */
const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Option names that would put a credential on the command line, where other processes and shell history see it. */
const CREDENTIAL =
  /token|bearer|secret|password|passwd|passphrase|pwd|credential|(api|access|private|auth)[-_]?key|^(key|code|otp)$/i;

/** Shows every control and invisible format code instead of sending it; a block of text keeps its newlines and tabs. */
function escaped(text: string, block: boolean): string {
  return text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (code) =>
    block && (code === "\n" || code === "\t")
      ? code
      : // Each half of a pair on its own, which is also how JSON writes it.
        code.replace(/./gs, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`),
  );
}

const unreachableMessage = (origin: string): string =>
  `Nothing answers at ${origin}. If the factory is stopped, start it with "pnpm factory:up" in the repository's folder. If it runs, check FACTORY_API_URL.`;

// These two are the only ways to the terminal.
const writeLine = (stream: Writable, text: string): void => void stream.write(`${escaped(text, false)}\n`);
const writeBlock = (stream: Writable, text: string): void => void stream.write(`${escaped(text, true)}\n`);

async function ask(io: Io, question: string): Promise<string> {
  if (!io.input.isTTY) throw new NoTerminal();
  io.err.write(`${escaped(question, false)} `);
  const lines = createInterface({ input: io.input, terminal: false });
  try {
    for await (const line of lines) return line;
    throw new NoTerminal();
  } finally {
    // A terminal never ends its input: left open, the command would not exit.
    lines.close();
  }
}

function requireHiddenInput(input: Io["input"]): void {
  if (!input.isTTY || !input.setRawMode) throw new NoTerminal();
}

async function askHidden(io: Io, question: string): Promise<string> {
  const { input, err } = io;
  requireHiddenInput(input);
  const wasRaw = input.isRaw === true;
  // readline disables terminal echo and edits the line without an output stream or history.
  const lines = createInterface({ input, terminal: true, historySize: 0 });
  const cancel = () => lines.close();
  lines.on("SIGINT", cancel).on("SIGTSTP", cancel);
  process.on("SIGINT", cancel).on("SIGTERM", cancel);
  try {
    writeLine(err, question);
    for await (const line of lines) return line;
    throw new InputCancelled();
  } finally {
    lines.close();
    if (wasRaw) input.setRawMode?.(true);
    process.off("SIGINT", cancel).off("SIGTERM", cancel);
  }
}

export interface Registry {
  add(verb: Verb): void;
  run(argv: readonly string[], io: Io): Promise<number>;
}

export function emptyRegistry(env: NodeJS.ProcessEnv = process.env): Registry {
  const verbs = new Map<string, Verb>();
  let broken: string | undefined;

  const help = (): string =>
    [
      `Usage: ${PROGRAM} [--project <id>] <command> [--json]`,
      "",
      "Commands:",
      ...[...verbs.values()].map((verb) => `  ${verb.name.padEnd(12)}${verb.summary}`),
      "",
      `${PROGRAM} <command> --help describes one command.`,
      "Exit: 0 done, 1 refused or failed, 2 wrong usage, 3 pending or unknown.",
    ].join("\n");

  const usage = (verb: Verb): string => {
    const options = Object.entries(verb.options ?? {}).map(
      ([name, { type }]) => `[--${name}${type === "string" ? " <value>" : ""}]`,
    );
    const args = verb.usage ?? [...options, "[--json]"].join(" ");
    return `Usage: ${PROGRAM} [--project <id>] ${verb.name} ${args}\n${verb.summary}`;
  };

  const registry: Registry = {
    // A bad registration is kept for run(), which reports it in one line instead of a stack.
    add(verb) {
      const credential = Object.keys(verb.options ?? {}).find((name) => CREDENTIAL.test(name));
      if (verbs.has(verb.name)) broken ??= `command already added: ${verb.name}`;
      else if (credential !== undefined) broken ??= `never taken from the command line: --${credential}`;
      else verbs.set(verb.name, verb);
    },

    // No message about the command line repeats an argument: a mistyped one may be a secret.
    async run(argv, io) {
      const { tokens } = parseArgs({ args: [...argv], options: GLOBALS, strict: false, tokens: true });
      const json = tokens.some((token) => token.kind === "option" && token.name === "json");
      const fail = (status: "refused" | "usage", message: string): number => {
        writeLine(io.err, json ? JSON.stringify({ status, message }) : `factory: ${message}`);
        return EXIT[status];
      };
      if (broken !== undefined) return fail("refused", `a command could not be added: ${broken}`);
      // parseArgs would keep the last one and drop the others, so the command could go to the wrong project.
      if (tokens.filter((token) => token.kind === "option" && token.name === "project").length > 1)
        return fail("usage", "Give --project only once.");

      // The verb is the first argument that is neither a global option nor the value of one.
      const at = tokens.find((token) => token.kind === "positional")?.index;
      let verb: Verb | undefined;
      let parsed: ReturnType<typeof parseArgs>;
      try {
        parsed = parseArgs({ args: argv.slice(0, at), options: GLOBALS, allowPositionals: true });
        if (at !== undefined) {
          // Keep "ticket <key>" a preview even for a ticket named "start" or "status".
          const subcommand = argv[at + 1];
          const grouped =
            argv[at] === "ticket" &&
            (subcommand === "start" || subcommand === "status") &&
            argv[at + 2] !== undefined &&
            !argv[at + 2]?.startsWith("-");
          verb = verbs.get(grouped ? subcommand : (argv[at] ?? ""));
          if (verb === undefined) return fail("usage", `unknown command; see ${PROGRAM} --help`);
          parsed = parseArgs({
            args: argv.toSpliced(at, grouped ? 2 : 1),
            options: { ...verb.options, ...GLOBALS },
            allowPositionals: true,
          });
        }
      } catch {
        const of = verb === undefined ? "" : `${verb.name} `;
        return fail("usage", `unknown or incomplete option; see ${PROGRAM} ${of}--help`);
      }
      const { values, positionals } = parsed;
      const project = typeof values.project === "string" ? values.project : undefined;
      if (project !== undefined && !PROJECT_ID.test(project)) return fail("usage", "--project is not a project ID");
      if (verb === undefined) {
        writeBlock(values.help === true ? io.out : io.err, json ? JSON.stringify({ help: help() }) : help());
        return values.help === true ? EXIT.ok : EXIT.usage;
      }
      if (values.help === true) {
        writeBlock(io.out, json ? JSON.stringify({ help: usage(verb) }) : usage(verb));
        return EXIT.ok;
      }

      const prompt = (question: string) => (json ? JSON.stringify({ question }) : question);
      try {
        const outcome = await verb.run({
          args: positionals,
          options: values,
          project,
          terminal: io.input.isTTY === true,
          ask: (question) => ask(io, prompt(question)),
          requireHiddenInput: () => requireHiddenInput(io.input),
          askHidden: (question) => askHidden(io, prompt(question)),
          show: (lines, data) => {
            if (json) return writeLine(io.err, JSON.stringify({ lines, ...data }));
            for (const line of lines) writeLine(io.err, line);
          },
        });
        switch (outcome.status) {
          case "ok":
            if (outcome.pager && !json)
              io.out.on("error", (error: NodeJS.ErrnoException) => {
                if (error.code !== "EPIPE") throw error;
              });
            if (json) writeLine(io.out, JSON.stringify(outcome.data));
            else writeBlock(io.out, outcome.text);
            break;
          case "applied": {
            const {
              status,
              commandId,
              project,
              result: { kind, id },
              note,
            } = outcome;
            writeLine(
              io.out,
              json
                ? JSON.stringify({ status, commandId, project, result: { kind, id }, takeover: outcome.takeover })
                : `Applied: ${commandId} (${project}). ${note ?? `Result: ${kind} ${id}.`}`,
            );
            if (!json && outcome.lines) for (const line of outcome.lines) writeLine(io.out, line);
            break;
          }
          case "pending": {
            const { status, commandId, retry } = outcome;
            writeLine(
              io.out,
              json
                ? JSON.stringify({ status, commandId, retry })
                : retry
                  ? `Pending: ${commandId}. Run this again to get the handoff: ${retry}`
                  : `Pending: ${commandId}. The factory has the command and is not done with it yet. See what came of it with: ${commandLine(undefined, "command", commandId)}`,
            );
            break;
          }
          case "project_request": {
            const { state, requestId, project, change } = outcome;
            const list = commandLine(undefined, "project", "list");
            const again = change
              ? `See with "${list}" what comes of it before you ask again.`
              : "To ask again, repeat the same call with this request ID. Without it, that would be a second request.";
            const message = `${outcome.message} ${again}`;
            writeLine(
              io.out,
              json
                ? JSON.stringify({ status: state, requestId, message, project })
                : change
                  ? message
                  : `${message} Request ID: ${requestId} (--request-id). See all with "${list}".`,
            );
            break;
          }
          case "unknown": {
            const { status, commandId, unsent, retry } = outcome;
            writeLine(
              io.out,
              json
                ? JSON.stringify({ status, commandId, retry })
                : unsent
                  ? `No command with ID ${commandId} was sent from this computer to this API. Check the ID, FACTORY_API_URL and FACTORY_STATE_DIR.`
                  : retry
                    ? `The outcome is unknown. Check with "${commandLine(undefined, "command", commandId)}" or repeat the command with ${retry}`
                    : `The outcome is unknown. Check with "${commandLine(undefined, "command", commandId)}".`,
            );
            break;
          }
          case "refused":
          case "declined": {
            const { status, code, commandId } = outcome;
            const projects = status === "refused" ? outcome.projects : undefined;
            const reason = status === "declined" ? outcome.reason : undefined;
            const recoveryCommand = status === "declined" ? outcome.recoveryCommand : undefined;
            const origin = status === "refused" ? outcome.origin : undefined;
            const refusal = origin === undefined ? refusalMessage(code, env) : unreachableMessage(origin);
            const own = outcome.sentence;
            const message =
              own ??
              (status === "refused" && outcome.ticketPreview
                ? ticketPreviewRefusal(code)
                : status === "refused" && outcome.refreshStep
                  ? `${refusal} Read the step again with ${outcome.refreshStep}`
                  : reason === undefined
                    ? refusal
                    : reasonText(reason));
            const details = [commandId && `Command ${commandId}.`, projects && `Projects: ${projects.join(", ")}.`];
            const summary = [`factory: ${status}: ${code}. ${message}`, ...details].filter(Boolean).join(" ");
            if (json)
              writeLine(
                io.err,
                JSON.stringify({ status, commandId, code, reason, message, projects, recoveryCommand }),
              );
            else {
              writeLine(io.err, summary);
              if (recoveryCommand) {
                writeLine(io.err, "Only if you accept this risk, run this in the factory's repository.");
                writeLine(io.err, recoveryCommand);
              }
            }
            break;
          }
          default:
            return fail("usage", outcome.message);
        }
        return EXIT[outcome.status];
      } catch (error) {
        // Neither the message nor the stack is printed: they may carry private text.
        if (error instanceof NoTerminal) return fail("usage", "this needs an answer typed at a terminal");
        if (error instanceof InputCancelled) return fail("usage", "terminal input cancelled");
        return fail("refused", "the command failed");
      }
    },
  };
  return registry;
}
