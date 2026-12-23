// The factory command with synthetic verbs, standing in for the features that will add theirs.
import { createRegistry, type Verb } from "../src/index.ts";

/** Text as a hostile server could send it: ANSI, OSC 52, a C1 CSI, a carriage return and a bidi override. */
const HOSTILE = "a\x1b[2J\x1b]52;c;eA==\x07\u009b31m\rb\u202ec\u200bd\u{e0041}\x7f";

const verb = (name: string, run: Verb["run"], options: Verb["options"] = {}): Verb => ({
  name,
  summary: `Synthetic ${name}.`,
  options,
  run,
});

const registry = createRegistry();
registry.add(
  verb(
    "say",
    async ({ args, options, project }) => ({
      status: "ok",
      data: { said: HOSTILE, args, loud: options.loud === true, project },
      text: `${HOSTILE}\n\tsecond line`,
    }),
    { loud: { type: "boolean" } },
  ),
);
registry.add(
  verb("refuse", async () => ({
    status: "refused",
    code: `not_found\n${HOSTILE}`,
  })),
);
// A server's own words about a refusal, passed on by mistake.
const refusal = { status: "refused", code: "not_found", message: "private-canary" } as const;
registry.add(verb("deny", async () => refusal));
registry.add(verb("misuse", async () => ({ status: "usage", message: "name an item" })));
// An outcome may be a larger object than its declared fields, such as a server's reply passed on.
const reply = { status: "pending", commandId: "command-1", token: "private-canary" } as const;
registry.add(verb("wait", async () => reply));
const unprintable = {
  toJSON() {
    throw new Error("private-canary");
  },
};
registry.add(verb("garble", async () => ({ status: "ok", data: unprintable, text: "" })));
registry.add(
  verb("crash", async () => {
    throw new Error("private-canary");
  }),
);
registry.add(
  verb("ask", async ({ ask }) => {
    const answer = await ask(`Name ${HOSTILE}?`);
    return { status: "ok", data: { answer }, text: answer };
  }),
);

const mode = process.env.HARNESS ?? "";
const again = async () => ({ status: "usage", message: "second" }) as const;
if (mode === "duplicate") registry.add(verb("say", again));
if (mode === "hostile-duplicate") {
  registry.add(verb("bad\u202e\nname", again));
  registry.add(verb("bad\u202e\nname", again));
}
if (mode.startsWith("option:")) registry.add(verb("login", again, { [mode.slice(7)]: { type: "string" } }));

process.exitCode = await registry.run(process.argv.slice(2), {
  input: mode === "terminal" ? Object.assign(process.stdin, { isTTY: true }) : process.stdin,
  out: process.stdout,
  err: process.stderr,
});
