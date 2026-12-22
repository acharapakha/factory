// The factory command with synthetic verbs, standing in for the features that will add theirs.
import { createRegistry, type Verb } from "../src/index.ts";

/** Text as a hostile server could send it: ANSI, OSC 52, a C1 CSI, a carriage return and a bidi override. */
const HOSTILE = "a\x1b[2J\x1b]52;c;eA==\x07\u009b31m\rb\u202ec\x7f";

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
    async ({ args, options }) => ({
      status: "ok",
      data: { said: HOSTILE, args, loud: options.loud === true },
      text: `${HOSTILE}\n\tsecond line`,
    }),
    { loud: { type: "boolean" } },
  ),
);
registry.add(verb("refuse", async () => ({ status: "refused", message: HOSTILE })));
registry.add(verb("misuse", async () => ({ status: "usage", message: "name an item" })));
registry.add(verb("wait", async () => ({ status: "pending", commandId: "command-1" })));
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

const mode = process.env.HARNESS;
if (mode === "duplicate") registry.add(verb("say", async () => ({ status: "refused", message: "second" })));
if (mode === "token-option")
  registry.add(verb("login", async () => ({ status: "refused", message: "" }), { "api-token": { type: "string" } }));

process.exitCode = await registry.run(process.argv.slice(2), {
  input: mode === "terminal" ? Object.assign(process.stdin, { isTTY: true }) : process.stdin,
  out: process.stdout,
  err: process.stderr,
});
