import { afterEach, describe, expect, it } from "bun:test";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { packRelease } from "../../../scripts/pack-release.ts";
import { writeBuild } from "../build.ts";
import { runInstalled } from "../installed.ts";

const WORKSPACE = realpathSync(join(import.meta.dirname, "../../.."));
const FORBIDDEN_HELP_TEXT =
  /\bcheckout\b|repository's folder|git clone|\b(?:pnpm|npm|yarn|bun|npx|pnpx|corepack|turbo)\b|\b(?:apps|packages|deploy|scripts)\/\S+|\b[A-Za-z0-9_-]+\.(?:ts|mjs|js)\b/i;

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

function installation() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-installed-")));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const checkout = join(root, "checkout");
  const local = join(checkout, "deploy", "local");
  const cli = join(checkout, "apps", "cli", "src");
  const cwd = join(root, "user project");
  const link = join(root, "factory");
  mkdirSync(local, { recursive: true });
  mkdirSync(cli, { recursive: true });
  mkdirSync(cwd);
  writeFileSync(join(checkout, "package.json"), '{"type":"module"}');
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
      (line) => {
        stderr += line;
      },
    );
    return { ...result, stdout, stderr };
  };
  return { checkout, cwd, run };
}

function assertInstalledHelp(text: string): void {
  expect(text).toMatch(/^Usage:\n/m);
  expect(text).toContain("factory up [--after-update] [--newest-board]");
  expect(text).toContain("factory [--project <id>] <command> [arguments] [--json]");
  expect(text).toContain("factory --version");
  for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own", "status"]) {
    expect(text).toMatch(new RegExp(`^ {2}${command}\\b`, "m"));
  }
  expect(text).toMatch(/^ {2}status +Show progress on <item>/m);
  expect(text).not.toMatch(FORBIDDEN_HELP_TEXT);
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

  it("launcher commands go to the launcher and other arguments go to the terminal, including in a checkout", async () => {
    const { checkout, run } = installation();
    mkdirSync(join(checkout, ".git"));
    for (const command of ["up", "resume", "recovery", "secrets", "board", "connector", "project", "own"]) {
      expect((await run(command)).response?.program, command).toBe("launcher");
    }
    for (const args of [
      ["status", "item-1"],
      ["other-command", "--json"],
      ["--project", "project-id", "resume", "item"],
    ]) {
      const result = (await run(...args)).response;
      if (!result) expect.unreachable();
      expect(result.program).toBe("terminal");
      expect(result.args).toStrictEqual(args);
    }
    const checkoutVersion = await run("--version");
    expect(checkoutVersion.status).toBe(1);
    expect(checkoutVersion.stdout).toBe("");
    expect(checkoutVersion.stderr).toMatch(/not an unpacked release/);
  });

  it("bare invocation and help list launcher and ticket commands without checkout or developer tool references", async () => {
    const { run } = installation();
    for (const args of [[], ["help"], ["--help"], ["-h"]]) {
      const result = await run(...args);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stderr).toBe("");
      expect(result.response).toBeUndefined();
      assertInstalledHelp(result.stdout);
    }
    for (const args of [
      ["help", "extra"],
      ["--version", "extra"],
    ]) {
      const wrong = await run(...args);
      expect(wrong.status).toBe(2);
      expect(wrong.stdout).toBe("");
      expect(wrong.stderr).not.toMatch(FORBIDDEN_HELP_TEXT);
    }
  });

  it("an unpacked release archive reports its version and build and helps from an unrelated empty folder after the build folder is gone", async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-unpacked-")));
    registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));

    const buildFolder = join(root, "build");
    const outputFolder = join(root, "output");
    const unpackedFolder = join(root, "unpacked");
    const binFolder = join(root, "bin");
    const emptyFolder = join(root, "empty");
    const otherCheckout = join(root, "other-checkout");
    mkdirSync(outputFolder);
    mkdirSync(binFolder);
    mkdirSync(emptyFolder);
    mkdirSync(join(otherCheckout, ".git"), { recursive: true });
    writeFileSync(join(otherCheckout, ".git", "HEAD"), `${"f".repeat(40)}\n`);

    const copyFromWorkspace = (path: string) => {
      const target = join(buildFolder, path);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(join(WORKSPACE, path), target, { recursive: true, verbatimSymlinks: true });
    };
    for (const path of [
      "package.json",
      "deploy/local/installed.ts",
      "deploy/local/build.ts",
      "deploy/local/command.ts",
      "packages/platform/scan/src/pin.ts",
      "apps/cli/package.json",
      "apps/cli/src",
      "packages/contracts/package.json",
      "packages/contracts/src",
      "packages/contracts/kernel",
      "packages/contracts/documents",
      "packages/contracts/generated",
      "node_modules/.pnpm/lock.yaml",
    ]) {
      copyFromWorkspace(path);
    }
    const copyLinkedPackage = (linkPath: string) => {
      const sourceLink = join(WORKSPACE, linkPath);
      const destinationLink = join(buildFolder, linkPath);
      if (!lstatSync(destinationLink, { throwIfNoEntry: false })) {
        mkdirSync(dirname(destinationLink), { recursive: true });
        symlinkSync(readlinkSync(sourceLink), destinationLink);
      }
      const relativeEntry = relative(WORKSPACE, dirname(dirname(realpathSync(sourceLink))));
      if (relativeEntry.startsWith("node_modules/.pnpm/") && !existsSync(join(buildFolder, relativeEntry))) {
        copyFromWorkspace(relativeEntry);
        const innerModules = join(WORKSPACE, relativeEntry, "node_modules");
        for (const name of readdirSync(innerModules)) {
          const child = join(relativeEntry, "node_modules", name);
          if (lstatSync(join(WORKSPACE, child)).isSymbolicLink()) copyLinkedPackage(child);
        }
      }
    };
    copyLinkedPackage("apps/cli/node_modules/@acharapakha/factory-contracts");
    copyLinkedPackage("packages/contracts/node_modules/ajv");
    copyLinkedPackage("packages/contracts/node_modules/canonicalize");

    const releaseCommit = "0123456789abcdef0123456789abcdef01234567";
    writeBuild(buildFolder, releaseCommit);
    await packRelease(buildFolder, "1.4.0", outputFolder, (sourceRoot, paths, archive) => {
      for (const path of paths) {
        const source = join(sourceRoot, path);
        const target = join(unpackedFolder, path);
        if (lstatSync(source).isDirectory()) mkdirSync(target, { recursive: true });
        else cpSync(source, target, { verbatimSymlinks: true });
      }
      writeFileSync(archive, "packed");
    });

    rmSync(buildFolder, { recursive: true, force: true });
    rmSync(outputFolder, { recursive: true, force: true });
    expect(existsSync(buildFolder)).toBe(false);
    expect(existsSync(outputFolder)).toBe(false);

    const factoryBin = join(binFolder, "factory");
    symlinkSync(join("..", "unpacked", "deploy", "local", "installed.ts"), factoryBin);

    const unpackedModule = (await import(
      pathToFileURL(join(unpackedFolder, "deploy/local/installed.ts")).href
    )) as typeof import("../installed.ts");

    const invokeFrom = (cwd: string, ...args: string[]) => {
      const previous = process.cwd();
      process.chdir(cwd);
      try {
        let stdout = "";
        let stderr = "";
        const result = unpackedModule.runInstalled(
          [process.execPath, factoryBin, ...args],
          () => expect.unreachable("version and help must not start another process"),
          (text) => {
            stdout += text;
          },
          (text) => {
            stderr += text;
          },
        );
        return { status: result.status, stdout, stderr };
      } finally {
        process.chdir(previous);
      }
    };

    for (const folder of [emptyFolder, otherCheckout]) {
      const versionResult = invokeFrom(folder, "--version");
      expect(versionResult).toStrictEqual({
        status: 0,
        stdout: "Factory 1.4.0 (build 0123456789ab)\n",
        stderr: "",
      });
    }

    const helpResult = invokeFrom(emptyFolder, "help");
    expect(helpResult.status, helpResult.stderr).toBe(0);
    expect(helpResult.stderr).toBe("");
    assertInstalledHelp(helpResult.stdout);

    writeFileSync(join(unpackedFolder, "deploy/local/command.ts"), "// tampered\n");
    const tampered = invokeFrom(emptyFolder, "--version");
    expect(tampered.status).toBe(1);
    expect(tampered.stdout).toBe("");
    expect(tampered.stderr).toMatch(/deploy\/local\/command\.ts.*changed/);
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
