import { afterEach, describe, expect, it } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { runInstalled } from "../installed.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function installation() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-installed-")));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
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

  const run = async (...args: string[]) => {
    let stdout = "";
    let stderr = "";
    const input = new PassThrough();
    input.end("piped input\n");
    const result = await runInstalled(
      [process.execPath, link, ...args],
      async (file, argv) => {
        expect(file).toBe(process.execPath);
        expect(argv[0]).toBe(process.execPath);
        if (argv[2] === "--help") {
          expect(argv[1]).toBe(join(cli, "main.ts"));
          stdout += "Terminal commands: status, queue\n";
          return { status: 0 };
        }
        const program = argv[1] === join(local, "factory.ts") ? "launcher" : "terminal";
        if (program === "terminal") expect(argv[1]).toBe(join(cli, "main.ts"));
        stderr += "stand-in stderr\n";
        const bytes: Buffer[] = [];
        for await (const chunk of input) bytes.push(chunk);
        return { status: 23, response: { program, cwd, args: argv.slice(2), input: Buffer.concat(bytes).toString() } };
      },
      (line) => {
        stdout += line;
      },
    );
    return { ...result, stdout, stderr };
  };
  return { cwd, run };
}

describe("installed", () => {
  it("the installed link keeps the caller's folder, arguments, streams and exit code", async () => {
    const { cwd, run } = installation();
    const args = ["up", "two words", "", "--literal=$(false)"];
    const result = await run(...args);
    expect(result.status).toBe(23);
    expect(result.stderr).toBe("stand-in stderr\n");
    expect(result.response).toStrictEqual({ program: "launcher", cwd, args, input: "piped input\n" });
  });

  it("launcher commands go to the launcher and other arguments go to the terminal", async () => {
    const { run } = installation();
    for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"]) {
      expect((await run(command)).response?.program, command).toBe("launcher");
    }
    for (const args of [
      ["other-command", "--json"],
      ["--project", "project-id", "resume", "item"],
    ]) {
      const result = (await run(...args)).response;
      if (!result) expect.unreachable();
      expect(result.program).toBe("terminal");
      expect(result.args).toStrictEqual(args);
    }
  });

  it("bare invocation and help show both command sets", async () => {
    const { run } = installation();
    for (const args of [[], ["help"]]) {
      const result = await run(...args);
      expect(result.status, result.stderr).toBe(0);
      for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"]) {
        expect(result.stdout).toMatch(new RegExp(`\\b${command}\\b`));
      }
      expect(result.stdout).toMatch(/Terminal commands: status, queue/);
    }
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
