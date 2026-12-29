import { expect, onTestFinished, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function installation() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-installed-")));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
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

test("the installed link keeps the caller's folder, arguments, streams and exit code", () => {
  const { cwd, run } = installation();
  const args = ["up", "two words", "", "--literal=$(false)"];
  const result = run(...args);
  expect(result.error).toBeFalsy();
  expect(result.status).toBe(23);
  expect(result.stderr).toBe("stand-in stderr\n");
  expect(JSON.parse(result.stdout)).toStrictEqual({ program: "launcher", cwd, args, input: "piped input\n" });
});

test("launcher commands go to the launcher and other arguments go to the terminal", () => {
  const { run } = installation();
  for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"]) {
    expect(JSON.parse(run(command).stdout).program, command).toBe("launcher");
  }
  for (const args of [
    ["other-command", "--json"],
    ["--project", "project-id", "resume", "item"],
  ]) {
    const result = JSON.parse(run(...args).stdout);
    expect(result.program).toBe("terminal");
    expect(result.args).toStrictEqual(args);
  }
});

test("the installed link preserves signal termination", () => {
  const { run } = installation();
  const result = run("signal-test");
  expect(result.error).toBeFalsy();
  expect(result.signal).toBe("SIGTERM");
});

test("bare invocation and help show both command sets", () => {
  const { run } = installation();
  for (const args of [[], ["help"]]) {
    const result = run(...args);
    expect(result.error).toBeFalsy();
    expect(result.status, result.stderr).toBe(0);
    for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"]) {
      expect(result.stdout).toMatch(new RegExp(`\\b${command}\\b`));
    }
    expect(result.stdout).toMatch(/Terminal commands: status, queue/);
  }
});
