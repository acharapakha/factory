import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";

const APP = join(import.meta.dirname, "..");

function spawn(command: string, args: readonly string[], env: Record<string, string> = {}, input = "") {
  const run = spawnSync(command, args, {
    cwd: APP,
    env: { PATH: dirname(process.execPath), ...env },
    input,
    encoding: "utf8",
    timeout: 10_000,
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

/** The command with the harness's synthetic verbs. */
const factory = (args: readonly string[], mode = "", input = "") =>
  spawn(process.execPath, ["tests/harness.ts", ...args], { HARNESS: mode }, input);

/** Anything a terminal acts on, apart from the newline and tab of ordinary text. */
const CONTROL = /[^\P{Cc}\n\t]|\p{Bidi_Control}/u;

// Why: the shipped file must run as a command by itself, and help is how a person or agent finds the verbs.
test("the executable prints help and exits 0", () => {
  const run = spawn(join(APP, "src/main.ts"), ["--help"]);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^Usage: factory <command> \[--json\]/);
  assert.equal(run.stderr, "");
});

// Why: a verb a feature adds must show up without anyone editing the help.
test("help lists each added verb", () => {
  const run = factory(["-h"]);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^ {2}say +Synthetic say\.$/m);
  assert.match(run.stdout, /^ {2}wait +Synthetic wait\.$/m);
  assert.equal(factory(["say", "--help"]).stdout, "Usage: factory say [--loud] [--json]\nSynthetic say.\n");
});

// Why: scripts tell wrong usage from refusal by exit code, and a mistyped argument may be a secret.
test("an unknown verb, an unknown option or no verb is wrong usage and echoes nothing", () => {
  for (const args of [["private-canary"], ["say", "--private-canary=x"], []]) {
    const run = factory(args);
    assert.equal(run.status, 2, args.join(" "));
    assert.equal(run.stdout, "");
    assert.match(run.stderr, /--help|^Usage:/);
    assert.doesNotMatch(run.stderr, /private-canary/);
  }
});

// Why: a second verb of one name would silently replace or hide the first.
test("a duplicate verb stops the command before anything runs", () => {
  const run = factory(["say"], "duplicate");
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /command already added: say/);
});

// Why: a command line is visible to other processes and kept in shell history.
test("no token is taken from the command line, and no verb can declare an option for one", () => {
  const passed = factory(["say", "--token", "private-canary"]);
  assert.equal(passed.status, 2);
  assert.doesNotMatch(`${passed.stdout}${passed.stderr}`, /private-canary/);
  const declared = factory(["--help"], "token-option");
  assert.equal(declared.status, 1);
  assert.match(declared.stderr, /never taken from the command line: --api-token/);
});

// Why: the exit codes are the contract scripts branch on; an unexpected error may carry private text.
test("a verb's outcome sets the exit code", () => {
  assert.equal(factory(["say"]).status, 0);
  assert.equal(factory(["refuse"]).status, 1);
  assert.deepEqual(factory(["misuse"]), { status: 2, stdout: "", stderr: "factory: name an item\n" });
  assert.deepEqual(factory(["wait"]), { status: 3, stdout: "Pending: command-1\n", stderr: "" });
  assert.deepEqual(JSON.parse(factory(["wait", "--json"]).stdout), { status: "pending", commandId: "command-1" });
  assert.deepEqual(factory(["crash"]), { status: 1, stdout: "", stderr: "factory: the command failed\n" });
});

// Why: text from a server or another person must not move the cursor, write the clipboard or reorder a line.
test("no control code from outside reaches the terminal", () => {
  const said = factory(["say"]);
  assert.doesNotMatch(said.stdout, CONTROL);
  assert.match(said.stdout, /^a\\u001b\[2J.*\n\tsecond line\n$/);
  const refused = factory(["refuse"]);
  assert.doesNotMatch(refused.stderr, CONTROL);
  assert.match(refused.stderr, /^factory: a\\u001b/);
});

// Why: a program reading JSON needs the value unchanged, while the bytes stay harmless on a terminal.
test("--json prints the same value with every control code escaped", () => {
  const run = factory(["--json", "say", "--loud", "x"]);
  assert.equal(run.status, 0);
  assert.doesNotMatch(run.stdout.trimEnd(), /\p{Cc}|\p{Bidi_Control}/u);
  assert.deepEqual(JSON.parse(run.stdout), {
    said: "a\x1b[2J\x1b]52;c;eA==\x07\u009b31m\rb\u202ec\x7f",
    args: ["x"],
    loud: true,
  });
});

// Why: a script or agent has nobody to answer, so a prompt must fail at once rather than wait or take piped data.
test("without a terminal a question is wrong usage; at a terminal the typed line answers it", () => {
  const piped = factory(["ask"], "", "piped\n");
  assert.equal(piped.status, 2);
  assert.equal(piped.stdout, "");
  assert.equal(piped.stderr, "factory: this needs an answer typed at a terminal\n");
  const typed = factory(["ask"], "terminal", "Ada\n");
  assert.equal(typed.status, 0);
  assert.equal(typed.stdout, "Ada\n");
  assert.doesNotMatch(typed.stderr, CONTROL);
  assert.equal(factory(["ask"], "terminal").status, 2);
});
