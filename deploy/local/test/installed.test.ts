import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

function installation(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-installed-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const local = join(root, "checkout", "deploy", "local");
  const cli = join(root, "checkout", "apps", "cli", "src");
  const cwd = join(root, "user project");
  const link = join(root, "factory");
  mkdirSync(local, { recursive: true });
  mkdirSync(cli, { recursive: true });
  mkdirSync(cwd);
  writeFileSync(join(root, "checkout", "package.json"), '{"type":"module"}');
  copyFileSync(join(import.meta.dirname, "../installed.ts"), join(local, "installed.ts"));
  symlinkSync(join("checkout", "deploy", "local", "installed.ts"), link);

  for (const [file, program] of [
    [join(local, "factory.ts"), "launcher"],
    [join(cli, "main.ts"), "terminal"],
  ] as const) {
    writeFileSync(
      file,
      `import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "--help") {
  console.log("Terminal commands: status, queue");
} else if (args[0] === "signal-test") {
  process.kill(process.pid, "SIGTERM");
} else {
  console.log(JSON.stringify({ program: ${JSON.stringify(program)}, cwd: process.cwd(), args, input: readFileSync(0, "utf8") }));
  console.error("stand-in stderr");
  process.exitCode = 23;
}
`,
    );
  }
  return {
    cwd,
    run: (...args: string[]) => spawnSync(link, args, { cwd, encoding: "utf8", input: "piped input\n", timeout: 5000 }),
  };
}

test("the installed link keeps the caller's folder, arguments, streams and exit code", (t) => {
  const { cwd, run } = installation(t);
  const args = ["up", "two words", "", "--literal=$(false)"];
  const result = run(...args);
  assert.ifError(result.error);
  assert.equal(result.status, 23);
  assert.equal(result.stderr, "stand-in stderr\n");
  assert.deepEqual(JSON.parse(result.stdout), { program: "launcher", cwd, args, input: "piped input\n" });
});

test("launcher commands go to the launcher and other arguments go to the terminal", (t) => {
  const { run } = installation(t);
  for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"]) {
    assert.equal(JSON.parse(run(command).stdout).program, "launcher", command);
  }
  for (const args of [
    ["other-command", "--json"],
    ["--project", "project-id", "resume", "item"],
  ]) {
    const result = JSON.parse(run(...args).stdout);
    assert.equal(result.program, "terminal");
    assert.deepEqual(result.args, args);
  }
});

test("the installed link preserves signal termination", (t) => {
  const { run } = installation(t);
  const result = run("signal-test");
  assert.ifError(result.error);
  assert.equal(result.signal, "SIGTERM");
});

test("bare invocation and help show both command sets", (t) => {
  const { run } = installation(t);
  for (const args of [[], ["help"]]) {
    const result = run(...args);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"]) {
      assert.match(result.stdout, new RegExp(`\\b${command}\\b`));
    }
    assert.match(result.stdout, /Terminal commands: status, queue/);
  }
});
