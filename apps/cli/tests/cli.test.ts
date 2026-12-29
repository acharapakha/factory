import { expect, test } from "bun:test";
import { spawnSync, spawn as start } from "node:child_process";
import { dirname, join } from "node:path";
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
  expect(run.status).toBe(0);
  expect(run.stdout).toMatch(/^Usage: node apps\/cli\/src\/main\.ts \[--project <id>\] <command> \[--json\]/);
  expect(run.stderr).toBe("");
});

// Why: a verb a feature adds must show up without anyone editing the help.
test("help lists each added verb", () => {
  const run = factory(["-h"]);
  expect(run.status).toBe(0);
  expect(run.stdout).toMatch(/^ {2}say +Synthetic say\.$/m);
  expect(run.stdout).toMatch(/^ {2}wait +Synthetic wait\.$/m);
  expect(factory(["say", "--help"]).stdout).toBe(
    "Usage: node apps/cli/src/main.ts [--project <id>] say [--loud] [--json]\nSynthetic say.\n",
  );
});

// Why: scripts tell wrong usage from refusal by exit code, and a mistyped argument may be a secret.
test("an unknown verb, an unknown option or no verb is wrong usage and echoes nothing", () => {
  for (const args of [["private-canary"], ["say", "--private-canary=x"], []]) {
    const run = factory(args);
    expect(run.status, args.join(" ")).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).toMatch(/--help|^Usage:/);
    expect(run.stderr).not.toMatch(/private-canary/);
  }
});

// Why: options may come before the verb, and an option's value must not be taken for the verb.
test("global options work before and after the verb, and the project reaches the verb", () => {
  for (const args of [
    ["--project", "p-1", "--json", "say"],
    ["say", "--json", "--project=p-1"],
  ]) {
    const run = factory(args);
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout).project).toBe("p-1");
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
    expect(factory(args), args.join(" ")).toStrictEqual({ status: 2, stdout: "", stderr: `factory: ${message}\n` });
    expect(factory([...args, "--json"]), args.join(" ")).toStrictEqual({
      status: 2,
      stdout: "",
      stderr: `${JSON.stringify({ status: "usage", message })}\n`,
    });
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
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout).project, args.join(" ")).toBe("p-1");
  }
  const run = factory(["say", "--json", "--", "--project", "x", "--project", "y"]);
  expect(run.status, run.stderr).toBe(0);
  expect(JSON.parse(run.stdout).args).toStrictEqual(["--project", "x", "--project", "y"]);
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
    expect(run.status, args.join(" ")).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).not.toMatch(/private-canary/);
  }
});

// Why: a second verb of one name would silently replace or hide the first, and its name is printed.
test("a duplicate verb stops the command with one escaped line before anything runs", () => {
  for (const [mode, name] of [
    ["duplicate", "say"],
    ["hostile-duplicate", "bad\\u202e\\u000aname"],
  ]) {
    expect(factory(["say"], mode)).toStrictEqual({
      status: 1,
      stdout: "",
      stderr: `factory: a command could not be added: command already added: ${name}\n`,
    });
  }
});

// Why: a command line is visible to other processes and kept in shell history.
test("no token is taken from the command line, and no verb can declare an option for a credential", () => {
  const passed = factory(["say", "--token", "private-canary"]);
  expect(passed.status).toBe(2);
  expect(`${passed.stdout}${passed.stderr}`).not.toMatch(/private-canary/);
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
    expect(declared.status, name).toBe(1);
    expect(declared.stderr).toMatch(new RegExp(`never taken from the command line: --${name}\n`));
  }
});

// Why: the exit codes are the contract scripts branch on; an unexpected error may carry private text.
test("a verb's outcome sets the exit code", () => {
  expect(factory(["say"]).status).toBe(0);
  expect(factory(["refuse"]).status).toBe(1);
  expect(factory(["misuse"])).toStrictEqual({ status: 2, stdout: "", stderr: "factory: name an item\n" });
  expect(factory(["wait"])).toStrictEqual({
    status: 3,
    stdout:
      "Pending: command-1. The factory has the command and is not done with it yet. See what came of it with: node apps/cli/src/main.ts command command-1\n",
    stderr: "",
  });
  expect(factory(["crash"])).toStrictEqual({
    status: 1,
    stdout: "",
    stderr: "factory: the command failed\n",
  });
});

// Why: a reply passed on whole may hold fields nobody meant to print.
test("--json prints only the declared fields of an outcome", () => {
  expect(factory(["wait", "--json"]).stdout).toBe('{"status":"pending","commandId":"command-1"}\n');
});

// Why: an error thrown while printing carries private text as easily as one thrown while working.
test("an outcome that cannot be serialised fails with one fixed line", () => {
  expect(factory(["garble", "--json"])).toStrictEqual({
    status: 1,
    stdout: "",
    stderr: '{"status":"refused","message":"the command failed"}\n',
  });
});

// Why: a refusal quotes a server, which must not be able to add a line that looks like the command's own.
test("a refusal is one line with its code and fixed sentence, as text and as JSON", () => {
  for (const args of [["refuse"], ["refuse", "--json"]]) {
    const run = factory(args);
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr.slice(0, -1)).not.toMatch(/\p{Cc}|\p{Cf}/u);
  }
  expect(factory(["refuse"]).stderr).toMatch(/^factory: refused: not_found\\u000aa.*\n$/);
});

// Why: a server's words about a refusal may quote private text, so only the code is shown.
test("a refusal never shows the server's own words", () => {
  expect(factory(["deny"])).toStrictEqual({
    status: 1,
    stdout: "",
    stderr: "factory: refused: not_found. The request was refused.\n",
  });
  expect(factory(["deny", "--json"])).toStrictEqual({
    status: 1,
    stdout: "",
    stderr: '{"status":"refused","code":"not_found","message":"The request was refused."}\n',
  });
});

// Why: text from a server or another person must not move the cursor, write the clipboard or reorder a line.
test("no control code from outside reaches the terminal", () => {
  const said = factory(["say"]);
  expect(said.stdout).not.toMatch(CONTROL);
  expect(said.stdout).toMatch(/^a\\u001b\[2J.*\n\tsecond line\n$/);
});

// Why: a program reading JSON needs the value unchanged, while the bytes stay harmless on a terminal.
test("--json prints the same value with every control code escaped", () => {
  const run = factory(["--json", "say", "--loud", "x"]);
  expect(run.status).toBe(0);
  expect(run.stdout.trimEnd()).not.toMatch(/\p{Cc}|\p{Cf}/u);
  expect(JSON.parse(run.stdout)).toStrictEqual({
    said: "a\x1b[2J\x1b]52;c;eA==\x07\u009b31m\rb\u202ec\u200bd\u{e0041}\x7f",
    args: ["x"],
    loud: true,
  });
});

// Why: a script or agent has nobody to answer, so a prompt must fail at once rather than wait or take piped data.
test("without a terminal a question is wrong usage; at a terminal the typed line answers it", () => {
  const piped = factory(["ask"], "", "piped\n");
  expect(piped.status).toBe(2);
  expect(piped.stdout).toBe("");
  expect(piped.stderr).toBe("factory: this needs an answer typed at a terminal\n");
  const typed = factory(["ask"], "terminal", "Ada\n");
  expect(typed.status).toBe(0);
  expect(typed.stdout).toBe("Ada\n");
  expect(typed.stderr).not.toMatch(CONTROL);
  expect(factory(["ask"], "terminal").status).toBe(2);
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
  expect(status).toBe(0);
});
