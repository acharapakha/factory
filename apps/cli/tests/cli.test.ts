import assert from "node:assert/strict";
import { spawnSync, spawn as start } from "node:child_process";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { compiled } from "./terminal-fixture.ts";

const APP = join(import.meta.dirname, "..");

function spawn(command: string, args: readonly string[], env: Record<string, string> = {}, input = "") {
  const run = spawnSync(command, args, {
    cwd: APP,
    env: { PATH: dirname(process.execPath), ...compiled, ...env },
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
const CONTROL = /[^\P{Cc}\n\t]|\p{Cf}/u;

// Why: the shipped file must run as a command by itself, and help is how a person or agent finds the verbs.
test("the executable prints help and exits 0", () => {
  const run = spawn(join(APP, "src/main.ts"), ["--help"]);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^Usage: node apps\/cli\/src\/main\.ts \[--project <id>\] <command> \[--json\]/);
  assert.equal(run.stderr, "");
});

// Why: a verb a feature adds must show up without anyone editing the help.
test("help lists each added verb", () => {
  const run = factory(["-h"]);
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^ {2}say +Synthetic say\.$/m);
  assert.match(run.stdout, /^ {2}wait +Synthetic wait\.$/m);
  assert.equal(
    factory(["say", "--help"]).stdout,
    "Usage: node apps/cli/src/main.ts [--project <id>] say [--loud] [--json]\nSynthetic say.\n",
  );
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

// Why: options may come before the verb, and an option's value must not be taken for the verb.
test("global options work before and after the verb, and the project reaches the verb", () => {
  for (const args of [
    ["--project", "p-1", "--json", "say"],
    ["say", "--json", "--project=p-1"],
  ]) {
    const run = factory(args);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).project, "p-1");
  }
});

// Why: with the last project silently winning, a command could reach a project the person did not mean.
test("more than one --project is wrong usage, before anything runs, and no value is shown", () => {
  const message = "Give --project only once.";
  for (const args of [
    ["--project", "canary-a", "say", "--project", "canary-b"],
    ["--project=canary-a", "--project=canary-b", "say"],
    ["say", "--project=canary-a", "--project", "canary-a"],
    ["say", "--project", "canary/bad", "--project=canary-b"],
    ["--project", "canary/bad", "say", "--project=canary-b"],
    // Also ahead of the verb's lookup, and of help.
    ["--project=canary-a", "--project=canary-b", "canary-verb"],
    ["--help", "--project=canary-a", "--project=canary-b"],
  ]) {
    assert.deepEqual(factory(args), { status: 2, stdout: "", stderr: `factory: ${message}\n` }, args.join(" "));
    assert.deepEqual(
      factory([...args, "--json"]),
      { status: 2, stdout: "", stderr: `${JSON.stringify({ status: "usage", message })}\n` },
      args.join(" "),
    );
  }
});

// Why: only options are counted; what follows a bare -- belongs to the verb.
test("one --project reaches the verb, and words after -- are its arguments", () => {
  for (const args of [
    ["--project", "p-1", "say"],
    ["--project=p-1", "say"],
    ["say", "--project", "p-1"],
    ["say", "--project=p-1"],
  ]) {
    const run = factory([...args, "--json"]);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).project, "p-1", args.join(" "));
  }
  const run = factory(["say", "--json", "--", "--project", "x", "--project", "y"]);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout).args, ["--project", "x", "--project", "y"]);
});

// Why: a mistyped option must not be passed over, least of all because help was also asked for.
test("an unknown or incomplete option, or a malformed project, is wrong usage", () => {
  for (const args of [
    ["--help", "--private-canary"],
    ["--private-canary", "say"],
    ["say", "--help", "--private-canary"],
    ["--project"],
    ["--project", "private-canary/..", "say"],
    ["say", "--project", ""],
  ]) {
    const run = factory(args);
    assert.equal(run.status, 2, args.join(" "));
    assert.equal(run.stdout, "");
    assert.doesNotMatch(run.stderr, /private-canary/);
  }
});

// Why: a second verb of one name would silently replace or hide the first, and its name is printed.
test("a duplicate verb stops the command with one escaped line before anything runs", () => {
  for (const [mode, name] of [
    ["duplicate", "say"],
    ["hostile-duplicate", "bad\\u202e\\u000aname"],
  ]) {
    assert.deepEqual(factory(["say"], mode), {
      status: 1,
      stdout: "",
      stderr: `factory: a command could not be added: command already added: ${name}\n`,
    });
  }
});

// Why: a command line is visible to other processes and kept in shell history.
test("no token is taken from the command line, and no verb can declare an option for a credential", () => {
  const passed = factory(["say", "--token", "private-canary"]);
  assert.equal(passed.status, 2);
  assert.doesNotMatch(`${passed.stdout}${passed.stderr}`, /private-canary/);
  for (const name of [
    "api-token",
    "api-key",
    "apikey",
    "private-key",
    "key",
    "password",
    "passwd",
    "passphrase",
    "code",
    "otp",
  ]) {
    const declared = factory(["--help"], `option:${name}`);
    assert.equal(declared.status, 1, name);
    assert.match(declared.stderr, new RegExp(`never taken from the command line: --${name}\n`));
  }
});

// Why: the exit codes are the contract scripts branch on; an unexpected error may carry private text.
test("a verb's outcome sets the exit code", () => {
  assert.equal(factory(["say"]).status, 0);
  assert.equal(factory(["refuse"]).status, 1);
  assert.deepEqual(factory(["misuse"]), { status: 2, stdout: "", stderr: "factory: name an item\n" });
  assert.deepEqual(factory(["wait"]), {
    status: 3,
    stdout:
      "Pending: command-1. The factory has the command and is not done with it yet. See what came of it with: node apps/cli/src/main.ts command command-1\n",
    stderr: "",
  });
  assert.deepEqual(factory(["crash"]), {
    status: 1,
    stdout: "",
    stderr: "factory: the command failed\n",
  });
});

// Why: a reply passed on whole may hold fields nobody meant to print.
test("--json prints only the declared fields of an outcome", () => {
  assert.equal(factory(["wait", "--json"]).stdout, '{"status":"pending","commandId":"command-1"}\n');
});

// Why: an error thrown while printing carries private text as easily as one thrown while working.
test("an outcome that cannot be serialised fails with one fixed line", () => {
  assert.deepEqual(factory(["garble", "--json"]), {
    status: 1,
    stdout: "",
    stderr: '{"status":"refused","message":"the command failed"}\n',
  });
});

// Why: a refusal quotes a server, which must not be able to add a line that looks like the command's own.
test("a refusal is one line with its code and fixed sentence, as text and as JSON", () => {
  for (const args of [["refuse"], ["refuse", "--json"]]) {
    const run = factory(args);
    assert.equal(run.status, 1);
    assert.equal(run.stdout, "");
    assert.doesNotMatch(run.stderr.slice(0, -1), /\p{Cc}|\p{Cf}/u);
  }
  assert.match(factory(["refuse"]).stderr, /^factory: refused: not_found\\u000aa.*\n$/);
});

// Why: a server's words about a refusal may quote private text, so only the code is shown.
test("a refusal never shows the server's own words", () => {
  assert.deepEqual(factory(["deny"]), {
    status: 1,
    stdout: "",
    stderr: "factory: refused: not_found. The request was refused.\n",
  });
  assert.deepEqual(factory(["deny", "--json"]), {
    status: 1,
    stdout: "",
    stderr: '{"status":"refused","code":"not_found","message":"The request was refused."}\n',
  });
});

// Why: text from a server or another person must not move the cursor, write the clipboard or reorder a line.
test("no control code from outside reaches the terminal", () => {
  const said = factory(["say"]);
  assert.doesNotMatch(said.stdout, CONTROL);
  assert.match(said.stdout, /^a\\u001b\[2J.*\n\tsecond line\n$/);
});

// Why: a program reading JSON needs the value unchanged, while the bytes stay harmless on a terminal.
test("--json prints the same value with every control code escaped", () => {
  const run = factory(["--json", "say", "--loud", "x"]);
  assert.equal(run.status, 0);
  assert.doesNotMatch(run.stdout.trimEnd(), /\p{Cc}|\p{Cf}/u);
  assert.deepEqual(JSON.parse(run.stdout), {
    said: "a\x1b[2J\x1b]52;c;eA==\x07\u009b31m\rb\u202ec\u200bd\u{e0041}\x7f",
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

// Why: a terminal never ends its input, so the command must stop reading once the line is in.
test("the command ends after the answer while its input stays open", async () => {
  const child = start(process.execPath, ["tests/harness.ts", "ask"], {
    cwd: APP,
    env: { HARNESS: "terminal" },
    timeout: 5_000,
  });
  child.stdin.write("Ada\n");
  const status = await new Promise((resolve) => child.on("exit", resolve));
  child.stdin.destroy();
  assert.equal(status, 0);
});
