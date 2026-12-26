// security: checks the factory's security promise list and scans a Git commit range for secrets
// using the SHA-256-verified pinned gitleaks binary (git mode for diffs, stdin for commit messages).
//
//   node scripts/security.ts check-promises
//   node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { GITLEAKS, gitleaksTarget } from "../packages/platform/scan/src/pin.ts";
import { RULES_TOML } from "../packages/platform/scan/src/rules.ts";
import { type CiJob, SECURITY_PROMISES, type SecurityPromise } from "./security-promises.ts";

/** Any skip, todo, or narrowing marker disqualifies a listed test file. */
const FORBIDDEN_MARKERS = /\.(?:only|skip|todo)\s*\(|\b(?:skip|todo)\s*:/;
const SAFE_REV = /^(?!-)[^\s\0]+$/;
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function countTestCalls(source: string, name: string): number {
  const dq = escapeRe(JSON.stringify(name));
  const sq = escapeRe(`'${name.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`);
  return [...source.matchAll(new RegExp(`^\\s*(?:test|it)\\s*\\(\\s*(?:${dq}|${sq})\\s*[,)]`, "gm"))].length;
}

export function verifyPromises(
  promises: readonly SecurityPromise[] = SECURITY_PROMISES,
  root: string = process.cwd(),
): { readonly ok: boolean; readonly errors: readonly string[]; readonly summaryLines: readonly string[] } {
  const errors: string[] = [];
  const summaryLines = [
    "## Security promises",
    "",
    "| Promise | Status | Tests | Jobs |",
    "| --- | --- | ---: | --- |",
  ];
  const cache = new Map<string, string | null>();
  const read = (rel: string): string | null => {
    if (!cache.has(rel)) {
      const abs = resolve(root, rel);
      cache.set(rel, fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null);
    }
    return cache.get(rel) ?? null;
  };

  for (const entry of promises) {
    const local: string[] = [];
    if (entry.tests.length === 0) {
      if (entry.openGap && entry.openGap.reason.trim().length > 0) {
        summaryLines.push(`| ${entry.promise} | OPEN GAP (${entry.openGap.reason}) | 0 | — |`);
        continue;
      }
      local.push(`${entry.id}: promise has no tests and no documented open gap`);
    }
    const jobs = new Set<CiJob>();
    for (const ref of entry.tests) {
      jobs.add(ref.job);
      const source = read(ref.file);
      if (source === null) {
        local.push(`${entry.id}: missing test file ${ref.file}`);
        continue;
      }
      const bad = FORBIDDEN_MARKERS.exec(source);
      if (bad !== null) local.push(`${entry.id}: ${ref.file} contains forbidden marker "${bad[0]}"`);
      const count = countTestCalls(source, ref.test);
      if (count !== 1) local.push(`${entry.id}: expected 1 call for "${ref.test}" in ${ref.file}, found ${count}`);
    }
    errors.push(...local);
    const status = local.length > 0 ? "FAILED" : "OK";
    summaryLines.push(
      `| ${entry.promise} | ${status} | ${entry.tests.length} | ${[...jobs].sort().join(", ") || "—"} |`,
    );
  }
  return { ok: errors.length === 0, errors, summaryLines };
}

/** Verifies `binaryPath` is an absolute, non-link regular file matching the pinned gitleaks SHA-256. */
export function verifyScannerBinary(binaryPath: string): string | undefined {
  const target = gitleaksTarget(process.platform, process.arch);
  if (target === undefined) return `unsupported platform ${process.platform}-${process.arch}`;
  if (!isAbsolute(binaryPath)) return "scanner path must be absolute";
  try {
    if (fs.realpathSync(binaryPath) !== binaryPath || fs.lstatSync(binaryPath).isSymbolicLink()) {
      return "scanner path must not be or pass through a symlink";
    }
    const fd = fs.openSync(binaryPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      if (!fs.fstatSync(fd).isFile()) return "scanner path is not a regular file";
      const sha = createHash("sha256").update(fs.readFileSync(fd)).digest("hex");
      if (sha !== GITLEAKS.targets[target].binarySha256) return "scanner binary SHA-256 mismatch";
    } finally {
      fs.closeSync(fd);
    }
  } catch (error) {
    return error instanceof Error ? error.message : "scanner unreadable";
  }
  return undefined;
}

export interface ExecResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

export type RunScanner = (
  binaryPath: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly input?: string },
) => ExecResult;

const defaultRun: RunScanner = (binaryPath, args, { cwd, env, input }) => {
  const res = spawnSync(binaryPath, args, { cwd, env, input, encoding: "utf8", timeout: 60_000 });
  const base = { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
  return res.error === undefined ? base : { ...base, error: res.error };
};

/** Scans a Git commit range using gitleaks `git` mode (diffs) and `stdin` mode (commit messages). */
export function scanDiff(options: {
  readonly cwd: string;
  readonly base: string;
  readonly head: string;
  readonly binaryPath: string;
  readonly run?: RunScanner;
  readonly verifyBinary?: boolean;
}): { readonly ok: boolean; readonly commits: number; readonly detail: string } {
  const { cwd, base, head, binaryPath } = options;
  if (!SAFE_REV.test(base) || !SAFE_REV.test(head)) return { ok: false, commits: 0, detail: "invalid revision" };
  if (options.verifyBinary !== false) {
    const problem = verifyScannerBinary(binaryPath);
    if (problem !== undefined) return { ok: false, commits: 0, detail: problem };
  }

  const range = `${base}..${head}`;
  const git = (args: readonly string[]): string =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  let commits: number;
  try {
    commits = Number.parseInt(git(["rev-list", "--count", range]).trim(), 10);
  } catch {
    return { ok: false, commits: 0, detail: `could not resolve commit range ${range}` };
  }
  if (!Number.isSafeInteger(commits) || commits <= 0) {
    return { ok: false, commits: 0, detail: `empty commit range ${range}` };
  }

  const ignoreDir = fs.mkdtempSync(join(tmpdir(), "security-gitleaks-"));
  try {
    const run = options.run ?? defaultRun;
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? "/usr/bin:/bin", GITLEAKS_CONFIG_TOML: RULES_TOML };
    const common = [
      "--redact=100",
      "--no-banner",
      "--no-color",
      "--ignore-gitleaks-allow",
      `--gitleaks-ignore-path=${ignoreDir}`,
      "--exit-code=1",
    ];
    const fail = (what: string, res: ExecResult) => ({
      ok: false,
      commits,
      detail: `${what} failed (exit ${String(res.status)}): ${res.error?.message ?? (res.stderr || res.stdout).trim()}`,
    });

    // `-m --first-parent` keeps shallow PR merge checkouts scoped to the PR's own diff.
    const diffRun = run(binaryPath, ["git", `--log-opts=-m --first-parent ${range}`, ...common, cwd], { cwd, env });
    if (diffRun.error !== undefined || diffRun.status !== 0) return fail("diff scan", diffRun);

    // gitleaks `git` mode scans added diff hunks only, not commit messages; pipe messages through `stdin`.
    const messages = git(["log", "--format=%B", range]);
    if (messages.trim().length > 0) {
      const msgRun = run(binaryPath, ["stdin", ...common], { cwd, env, input: messages });
      if (msgRun.error !== undefined || msgRun.status !== 0) return fail("commit message scan", msgRun);
    }
    return { ok: true, commits, detail: `diff and commit messages clean (${commits} commits)` };
  } finally {
    fs.rmSync(ignoreDir, { recursive: true, force: true });
  }
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  const flag = (name: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  if (command === "check-promises") {
    const result = verifyPromises();
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: CI runs this script directly outside Turbo.
    const summary = process.env.GITHUB_STEP_SUMMARY;
    if (summary) fs.appendFileSync(summary, `${result.summaryLines.join("\n")}\n\n`);
    if (!result.ok) {
      for (const error of result.errors) console.error(`security: ${error}`);
      process.exitCode = 1;
      return;
    }
    const count = SECURITY_PROMISES.reduce((sum, entry) => sum + entry.tests.length, 0);
    console.log(`security: ${SECURITY_PROMISES.length} promises verified (${count} active tests)`);
    return;
  }
  if (command === "scan-diff") {
    const [base, head, binaryPath] = [flag("--base"), flag("--head") ?? "HEAD", flag("--scanner")];
    const result =
      base && binaryPath
        ? scanDiff({ cwd: process.cwd(), base, head, binaryPath })
        : {
            ok: false,
            detail: "Usage: node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>",
          };
    (result.ok ? console.log : console.error)(`security: ${result.detail}`);
    if (!result.ok) process.exitCode = 1;
    return;
  }
  console.error("Expected check-promises or scan-diff");
  process.exitCode = 1;
}

if (import.meta.main) main();
