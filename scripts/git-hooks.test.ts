import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Answer, standInFor } from "@acharapakha/factory-testkit-processes";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

interface Hooks {
  install(): void;
  preCommit(): boolean;
  prePush(): Promise<boolean>;
}

const script = readFileSync(join(import.meta.dirname, "git-hooks.ts"), "utf8");
const ref = "1".repeat(40);
const zero = "0".repeat(40);
const branch = `refs/heads/main ${ref} refs/heads/main ${zero}\n`;

async function repository({ dependencies = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "git-hooks-"));
  const previous = process.cwd();
  const ci = process.env.CI;
  const indexVariable = "GIT_INDEX_FILE";
  const gitIndex = process.env[indexVariable];
  const errors = spyOn(console, "error").mockImplementation(() => {});
  registerTestCleanup(() => {
    errors.mockRestore();
    process.chdir(previous);
    if (ci === undefined) delete process.env.CI;
    else process.env.CI = ci;
    if (gitIndex === undefined) delete process.env[indexVariable];
    else process.env[indexVariable] = gitIndex;
    rmSync(dir, { recursive: true, force: true });
  });
  const write = (path: string, text: string) => writeFileSync(join(dir, path), text);
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  mkdirSync(join(dir, "scripts"));
  write("scripts/git-hooks.ts", script);
  mkdirSync(join(dir, "p"));
  write("p/a.ts", "export const a: number = 1;\n");
  if (dependencies) {
    mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
    for (const name of ["biome", "turbo", "tsc"]) write(`node_modules/.bin/${name}`, "");
  }

  const index = new Map([["scripts/git-hooks.ts", script]]);
  let head = new Map(index);
  const stage = (...paths: string[]) => {
    for (const path of paths) index.set(path, read(path));
  };
  const staged = () => [...index].filter(([path, text]) => head.get(path) !== text).map(([path]) => path);
  const unstaged = () => [...index].filter(([path, text]) => read(path) !== text).map(([path]) => path);
  const config = new Map<string, string>();
  const checks: string[][] = [];
  const formats: string[][] = [];
  standInFor({
    git({ args }): Answer {
      const [literal, command, option, key, value] = args;
      if (literal === "config" && command === "--local" && option === "--get-all" && key) {
        const configured = config.get(key);
        return configured === undefined ? { status: 1 } : { stdout: `${configured}\n` };
      }
      if (literal === "--literal-pathspecs") {
        if (command === "rev-parse" && option === "--show-toplevel") return { stdout: `${dir}\n` };
        if (command === "config" && option === "--local" && key === "--replace-all" && value && args[5]) {
          config.set(value, args[5]);
          return {};
        }
        if (command === "diff" && option === "--name-only" && key === "-z") {
          const paths = value === "--cached" && args[5] === "--diff-filter=ACMR" ? staged() : unstaged();
          return { stdout: paths.map((path) => `${path}\0`).join("") };
        }
        if (command === "add" && option === "--") {
          stage(...args.slice(3));
          return {};
        }
      }
      throw new Error(`Unexpected git arguments: ${args.join(" ")}`);
    },
    biome({ args }): Answer {
      expect(args.slice(0, 3)).toEqual(["check", "--no-errors-on-unmatched", "--files-ignore-unknown=true"]);
      const [option, ...files] = args.slice(3);
      formats.push(args.slice(3));
      if (option === "--write") {
        for (const file of files) {
          if (read(file) === "export const a   =   1\n") write(file, "export const a = 1;\n");
        }
      }
      return {};
    },
    turbo({ args }): Answer {
      expect(args).toEqual(["run", "typecheck", "--output-logs=errors-only"]);
      checks.push([...args]);
      return read("p/a.ts").includes('"one"') ? { status: 1 } : {};
    },
    tsc({ args }): Answer {
      checks.push([...args]);
      return {};
    },
  });

  // The CLI keeps its handlers private. Expose them in memory and feed the push protocol from a fixture file.
  const input = join(dir, "push-input");
  const source = script
    .replace("import.meta.dirname", JSON.stringify(join(dir, "scripts")))
    .replace('readFileSync(0, "utf8")', `readFileSync(${JSON.stringify(input)}, "utf8")`);
  const hooks: Hooks = await import(
    `data:text/javascript,${encodeURIComponent(`${source}\nexport { install, preCommit, prePush };\n`)}`
  );
  delete process.env.CI;
  delete process.env[indexVariable];
  hooks.install();

  function commit() {
    if (existsSync(join(dir, "scripts/git-hooks.ts")) && !hooks.preCommit()) return false;
    head = new Map(index);
    return true;
  }
  function push(stdin: string) {
    write("push-input", stdin);
    return hooks.prePush();
  }
  const removeScript = () => {
    rmSync(join(dir, "scripts/git-hooks.ts"));
    index.delete("scripts/git-hooks.ts");
  };
  return {
    write,
    read,
    stage,
    removeScript,
    commit,
    push,
    config,
    errors,
    checks,
    formats,
    head: () => head,
    unstaged,
  };
}

describe("git hooks", () => {
  it("a badly formatted staged file is corrected and committed", async () => {
    const repo = await repository();
    repo.write("[id].ts", "export const a   =   1\n");
    repo.stage("[id].ts");
    expect(repo.commit()).toBe(true);
    expect(repo.formats).toEqual([["--write", "[id].ts"]]);
    expect(repo.head().get("[id].ts")).toBe("export const a = 1;\n");
    expect(repo.unstaged()).toEqual([]);
  });

  it("an unstaged part stays out of the commit", async () => {
    const repo = await repository();
    repo.write("a.ts", "export const a = 1;\n");
    repo.stage("a.ts");
    repo.write("a.ts", "export const a = 1;\nexport const later = 2;\n");
    expect(repo.commit()).toBe(true);
    expect(repo.formats).toEqual([["a.ts"]]);
    expect(repo.head().get("a.ts")).toBe("export const a = 1;\n");
    expect(repo.read("a.ts")).toBe("export const a = 1;\nexport const later = 2;\n");
  });

  it("a checkout without the script commits as before", async () => {
    const repo = await repository();
    repo.removeScript();
    expect(repo.config.get("hook.repo-pre-commit.event")).toBe("pre-commit");
    expect(repo.config.get("hook.repo-pre-commit.command")).toBe(
      "test ! -f scripts/git-hooks.ts || node scripts/git-hooks.ts pre-commit",
    );
    expect(repo.commit()).toBe(true);
    expect(repo.head().has("scripts/git-hooks.ts")).toBe(false);
    expect(repo.formats).toEqual([]);
  });

  it("a type error stops a push, and deleting a branch is not checked", async () => {
    const repo = await repository();
    expect(await repo.push(`${branch}refs/heads/main ${ref} refs/heads/other ${zero}\n`)).toBe(true);
    expect(repo.checks).toEqual([
      ["run", "typecheck", "--output-logs=errors-only"],
      ["-p", "scripts", "--incremental", "--tsBuildInfoFile", ".turbo/scripts.tsbuildinfo"],
      ["-p", "deploy/local", "--incremental", "--tsBuildInfoFile", ".turbo/local.tsbuildinfo"],
    ]);
    repo.write("p/a.ts", 'export const a: number = "one";\n');
    repo.stage("p/a.ts");
    expect(repo.commit()).toBe(true);
    expect(await repo.push(branch)).toBe(false);
    expect(repo.errors).toHaveBeenCalledWith(expect.stringMatching(/pre-push: correct the type errors/));
    expect(repo.checks).toHaveLength(6);
    expect(await repo.push(`(delete) ${zero} refs/heads/other ${ref}\n`)).toBe(true);
    expect(repo.checks).toHaveLength(6);
  });

  it("a push of tags alone is not checked", async () => {
    const repo = await repository();
    repo.write("p/a.ts", 'export const a: number = "one";\n');
    expect(await repo.push(`refs/tags/v1 ${ref} refs/tags/v1 ${zero}\n`)).toBe(true);
    expect(repo.checks).toEqual([]);
  });

  it("without installed dependencies, commit and push go through and say so", async () => {
    const repo = await repository({ dependencies: false });
    repo.write("a.ts", "export const a   =   1\n");
    repo.stage("a.ts");
    expect(repo.commit()).toBe(true);
    expect(repo.errors).toHaveBeenCalledWith(expect.stringMatching(/pre-commit: not checked: run pnpm install/));
    expect(await repo.push(branch)).toBe(true);
    expect(repo.errors).toHaveBeenCalledWith(expect.stringMatching(/pre-push: not checked: run pnpm install/));
    expect(repo.formats).toEqual([]);
    expect(repo.checks).toEqual([]);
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
