import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { parseArgs } from "node:util";

export interface Io {
  readonly input: Readable & { readonly isTTY?: boolean };
  readonly out: Writable;
  readonly err: Writable;
}

/** How a verb ended; the registry prints it and picks the exit code. */
export type Outcome =
  | { readonly status: "ok"; readonly data: object; readonly text: string }
  | { readonly status: "refused" | "usage"; readonly message: string }
  | { readonly status: "pending"; readonly commandId: string };

export interface Verb {
  readonly name: string;
  readonly summary: string;
  readonly options?: Readonly<Record<string, { readonly type: "string" | "boolean" }>>;
  run(call: {
    readonly args: readonly string[];
    readonly options: Readonly<Record<string, unknown>>;
    /** The line a person types. Without a terminal the command ends as wrong usage, reading nothing. */
    ask(question: string): Promise<string>;
  }): Promise<Outcome>;
}

const EXIT = { ok: 0, refused: 1, usage: 2, pending: 3 } as const;

/** Option names that would put a credential on the command line, where other processes and shell history see it. */
const CREDENTIAL = /token|bearer|secret|password|credential/i;

class NoTerminal extends Error {}

/** The only way to the terminal: every control and bidirectional code but newline and tab is shown, not sent. */
function write(stream: Writable, text: string): void {
  stream.write(
    text.replace(
      /[^\P{Cc}\n\t]|\p{Bidi_Control}/gu,
      (code) => `\\u${code.charCodeAt(0).toString(16).padStart(4, "0")}`,
    ),
  );
}

async function ask(io: Io, question: string): Promise<string> {
  if (!io.input.isTTY) throw new NoTerminal();
  write(io.err, `${question} `);
  for await (const line of createInterface({ input: io.input, terminal: false })) return line;
  throw new NoTerminal();
}

export function createRegistry(): { add(verb: Verb): void; run(argv: readonly string[], io: Io): Promise<number> } {
  const verbs = new Map<string, Verb>();

  const help = (): string =>
    [
      "Usage: factory <command> [--json]",
      "",
      "Commands:",
      ...[...verbs.values()].map((verb) => `  ${verb.name.padEnd(12)}${verb.summary}`),
      "",
      "factory <command> --help describes one command.",
      "Exit: 0 done, 1 refused or failed, 2 wrong usage, 3 pending or unknown.",
      "",
    ].join("\n");

  const usage = (verb: Verb): string => {
    const options = Object.entries(verb.options ?? {}).map(
      ([name, { type }]) => ` [--${name}${type === "string" ? " <value>" : ""}]`,
    );
    return `Usage: factory ${verb.name}${options.join("")} [--json]\n${verb.summary}\n`;
  };

  return {
    add(verb) {
      if (verbs.has(verb.name)) throw new Error(`command already added: ${verb.name}`);
      const credential = Object.keys(verb.options ?? {}).find((name) => CREDENTIAL.test(name));
      if (credential !== undefined) throw new Error(`never taken from the command line: --${credential}`);
      verbs.set(verb.name, verb);
    },

    // No message repeats an argument: a mistyped one may be a secret.
    async run(argv, io) {
      const fail = (status: "refused" | "usage", message: string): number => {
        write(io.err, `factory: ${message}\n`);
        return EXIT[status];
      };
      const at = argv.findIndex((arg) => !arg.startsWith("-"));
      if (at < 0) {
        const asked = argv.includes("--help") || argv.includes("-h");
        write(asked ? io.out : io.err, help());
        return asked ? EXIT.ok : EXIT.usage;
      }
      const verb = verbs.get(argv[at] ?? "");
      if (verb === undefined) return fail("usage", "unknown command; see factory --help");

      let parsed: ReturnType<typeof parseArgs>;
      try {
        parsed = parseArgs({
          args: argv.toSpliced(at, 1),
          options: { ...verb.options, json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
          allowPositionals: true,
        });
      } catch {
        return fail("usage", `unknown or incomplete option; see factory ${verb.name} --help`);
      }
      const { values, positionals } = parsed;
      if (values.help === true) {
        write(io.out, usage(verb));
        return EXIT.ok;
      }

      let outcome: Outcome;
      try {
        outcome = await verb.run({ args: positionals, options: values, ask: (question) => ask(io, question) });
      } catch (error) {
        // The error itself is not printed: it may carry private text.
        return error instanceof NoTerminal
          ? fail("usage", "this needs an answer typed at a terminal")
          : fail("refused", "the command failed");
      }
      switch (outcome.status) {
        case "ok":
          write(io.out, `${values.json === true ? JSON.stringify(outcome.data) : outcome.text}\n`);
          break;
        case "pending":
          write(io.out, `${values.json === true ? JSON.stringify(outcome) : `Pending: ${outcome.commandId}`}\n`);
          break;
        default:
          return fail(outcome.status, outcome.message);
      }
      return EXIT[outcome.status];
    },
  };
}
