// security: scans a Git commit range for secrets with the SHA-256-verified pinned gitleaks
// binary (added lines without rename hiding, commit messages and omitted blobs on stdin).
//
//   node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { GITLEAKS, gitleaksTarget } from "../packages/platform/scan/src/pin.ts";
import { RULES_TOML } from "../packages/platform/scan/src/rules.ts";

const SAFE_REV = /^(?!-)[^\s\0]+$/;
const ZERO_SHA = /^0+$/;
const EMPTY_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
const FORBIDDEN_FILE = /(?:^|\/)\.gitleaks(?:ignore|\.toml)$/;
const RAW_HEADER = /^:\d{6} (\d{6}) ([0-9a-f]+) ([0-9a-f]+) [A-Z]$/;
const CONTROL_GLOBS = [".gitleaksignore", "*/.gitleaksignore", ".gitleaks.toml", "*/.gitleaks.toml"];

export type ScanCode =
  | "clean"
  | "unsupported_platform"
  | "binary_path_not_absolute"
  | "binary_is_link"
  | "binary_not_file"
  | "binary_checksum_mismatch"
  | "binary_unreadable"
  | "invalid_revision"
  | "shallow_repository"
  | "unreadable_range"
  | "empty_range"
  | "ignore_file_forbidden"
  | "unscanned_change"
  | "git_failed"
  | "diff_scan_failed"
  | "message_scan_failed"
  | "omitted_file_scan_failed";

export interface ExecResult {
  readonly status: number | null;
  readonly spawnError?: string;
}

export type RunScanner = (
  binaryPath: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly input?: string | Buffer },
) => ExecResult;

export interface ScanResult {
  readonly ok: boolean;
  readonly commits: number;
  readonly code: ScanCode;
  readonly exitCode?: number | null;
}

const fail = (code: ScanCode, commits = 0, exitCode?: number | null): ScanResult =>
  exitCode === undefined ? { ok: false, commits, code } : { ok: false, commits, code, exitCode };

/** Verifies `binaryPath` is an absolute, non-link regular file matching the pinned gitleaks SHA-256. */
export function verifyScannerBinary(binaryPath: string): ScanCode | undefined {
  const target = gitleaksTarget(process.platform, process.arch);
  if (target === undefined) return "unsupported_platform";
  if (!isAbsolute(binaryPath)) return "binary_path_not_absolute";
  try {
    if (fs.realpathSync(binaryPath) !== binaryPath || fs.lstatSync(binaryPath).isSymbolicLink()) {
      return "binary_is_link";
    }
    const fd = fs.openSync(binaryPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      if (!fs.fstatSync(fd).isFile()) return "binary_not_file";
      const sha = createHash("sha256").update(fs.readFileSync(fd)).digest("hex");
      return sha === GITLEAKS.targets[target].binarySha256 ? undefined : "binary_checksum_mismatch";
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return "binary_unreadable";
  }
}

const defaultRun: RunScanner = (binaryPath, args, { cwd, env, input }) => {
  const res = spawnSync(binaryPath, args, {
    cwd,
    env,
    input,
    // Discard child stdout/stderr so scanner output or matched values can never leak.
    stdio: [input === undefined ? "ignore" : "pipe", "ignore", "ignore"],
    timeout: 60_000,
    windowsHide: true,
  });
  if (res.error === undefined) return { status: res.status };
  const code = "code" in res.error && typeof res.error.code === "string" ? res.error.code : "SPAWN_ERROR";
  return { status: res.status, spawnError: code };
};

function inspectChanges(rawOut: string, statOut: string): readonly string[] | ScanCode {
  if ((rawOut !== "" && !rawOut.endsWith("\0")) || (statOut !== "" && !statOut.endsWith("\0"))) {
    return "unscanned_change";
  }
  const raw = rawOut === "" ? [] : rawOut.slice(0, -1).split("\0");
  const stat = statOut === "" ? [] : statOut.slice(0, -1).split("\0");
  if (raw.length % 2 !== 0 || raw.length / 2 !== stat.length) return "unscanned_change";
  const omitted = new Set<string>();
  for (let i = 0; i < stat.length; i += 1) {
    const m = RAW_HEADER.exec(raw[i * 2] ?? "");
    const path = raw[i * 2 + 1] ?? "";
    const entry = stat[i] ?? "";
    const t1 = entry.indexOf("\t");
    const t2 = t1 < 0 ? -1 : entry.indexOf("\t", t1 + 1);
    if (m === null || t1 < 0 || t2 < 0 || entry.slice(t2 + 1) !== path) return "unscanned_change";
    if (FORBIDDEN_FILE.test(path)) return "ignore_file_forbidden";
    const [, newMode = "", oldSha = "", newSha = ""] = m;
    if (ZERO_SHA.test(newSha) || newSha === oldSha || newSha === EMPTY_BLOB) continue;
    if (newMode === "160000") return "unscanned_change";
    const [added, deleted] = [entry.slice(0, t1), entry.slice(t1 + 1, t2)];
    if (added === "-" || (added === "0" && deleted === "0")) omitted.add(newSha);
    else if (!/^[1-9]\d*$/.test(added) && !(added === "0" && /^[1-9]\d*$/.test(deleted))) return "unscanned_change";
  }
  return [...omitted];
}

/**
 * Scans every commit in `base..head`. Two-parent merges contribute only their own changes.
 * Git cannot remerge octopus merges, so compare those against each parent.
 */
export function scanDiff(options: {
  readonly cwd: string;
  readonly base: string;
  readonly head: string;
  readonly binaryPath: string;
  readonly run?: RunScanner;
  readonly verifyBinary?: boolean;
}): ScanResult {
  const { base, head, binaryPath } = options;
  const repo = resolve(options.cwd);
  if (!SAFE_REV.test(base) || !SAFE_REV.test(head) || ZERO_SHA.test(base) || ZERO_SHA.test(head)) {
    return fail("invalid_revision");
  }
  const binaryError = options.verifyBinary === false ? undefined : verifyScannerBinary(binaryPath);
  if (binaryError !== undefined) return fail(binaryError);

  const gitBuf = (args: readonly string[]): Buffer => {
    const result = spawnSync("git", args, { cwd: repo, maxBuffer: 64 * 1024 * 1024 });
    // A failed remerge can omit the patch, write a diagnostic and still exit zero.
    if (result.error || result.status !== 0 || result.stderr.length > 0) throw new Error("git_failed");
    return result.stdout;
  };
  const git = (args: readonly string[]): string => gitBuf(args).toString("utf8");

  let commits = 0;
  try {
    if (git(["rev-parse", "--is-shallow-repository"]).trim() === "true") return fail("shallow_repository");
    let range: string;
    try {
      const baseSha = git(["rev-parse", "--verify", `${base}^{commit}`]).trim();
      const headSha = git(["rev-parse", "--verify", `${head}^{commit}`]).trim();
      git(["merge-base", "--is-ancestor", baseSha, headSha]);
      range = `${baseSha}..${headSha}`;
    } catch {
      return fail("unreadable_range");
    }

    commits = Number.parseInt(git(["rev-list", "--count", range]).trim(), 10);
    if (!Number.isSafeInteger(commits) || commits <= 0) return fail("empty_range");

    const hasRootControl = [".gitleaksignore", ".gitleaks.toml"].some((name) => {
      try {
        return fs.lstatSync(join(repo, name)) !== undefined;
      } catch (e) {
        return !(typeof e === "object" && e !== null && "code" in e && e.code === "ENOENT");
      }
    });
    if (hasRootControl || git(["ls-files", "-z", "--", ...CONTROL_GLOBS]).length > 0) {
      return fail("ignore_file_forbidden", commits);
    }

    const workDir = fs.mkdtempSync(join(tmpdir(), "security-gitleaks-"));
    fs.chmodSync(workDir, 0o700);
    try {
      const run = options.run ?? defaultRun;
      const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? "/usr/bin:/bin", GITLEAKS_CONFIG_TOML: RULES_TOML };
      const common = [
        "--redact=100",
        "--no-banner",
        "--no-color",
        "--log-level=fatal",
        "--ignore-gitleaks-allow",
        `--gitleaks-ignore-path=${workDir}`,
        "--exit-code=1",
      ];
      const bad = (r: ExecResult): boolean => r.spawnError !== undefined || r.status !== 0;

      const omitted = new Set<string>();
      for (const mode of [
        ["--max-parents=2", "--remerge-diff"],
        ["--min-parents=3", "--diff-merges=separate"],
      ]) {
        const log = ["log", ...mode, "--root", "--no-renames", "--no-color", "--format="];
        const inspected = inspectChanges(
          git([...log, "--raw", "--no-abbrev", "-z", range]),
          git([...log, "--numstat", "-z", range]),
        );
        if (typeof inspected === "string") return fail(inspected, commits);
        for (const sha of inspected) omitted.add(sha);

        // Keep Git under our stderr check. A distinct marker separates additions from +++ file headers.
        const patch = git([...log, "-p", "-U0", "--output-indicator-new=>", range]);
        const input = patch
          .split("\n")
          .filter((line) => line.startsWith(">"))
          .map((line) => line.slice(1))
          .join("\n");
        if (input.length === 0) continue;
        const diffRun = run(binaryPath, ["stdin", ...common], { cwd: workDir, env, input });
        if (bad(diffRun)) return fail("diff_scan_failed", commits, diffRun.status);
      }

      const messages = git(["log", "--format=%B", range]);
      if (messages.trim().length > 0) {
        const msgRun = run(binaryPath, ["stdin", ...common], { cwd: workDir, env, input: messages });
        if (bad(msgRun)) return fail("message_scan_failed", commits, msgRun.status);
      }
      for (const sha of omitted) {
        const blob = gitBuf(["cat-file", "blob", sha]);
        if (blob.byteLength === 0) continue;
        const blobRun = run(binaryPath, ["stdin", ...common], { cwd: workDir, env, input: blob });
        if (bad(blobRun)) return fail("omitted_file_scan_failed", commits, blobRun.status);
      }
      return { ok: true, commits, code: "clean" };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  } catch {
    return fail("git_failed", commits);
  }
}

function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  const flag = (name: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const [base, head, binaryPath] = [flag("--base"), flag("--head") ?? "HEAD", flag("--scanner")];
  if (command !== "scan-diff" || !base || !binaryPath) {
    console.error("Usage: node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>");
    process.exitCode = 1;
    return;
  }
  const result = scanDiff({ cwd: process.cwd(), base, head, binaryPath });
  if (result.ok) console.log(`security: clean (${result.commits} commits)`);
  else {
    console.error(
      `security: failed (${result.code}${result.exitCode === undefined ? "" : `, exit ${String(result.exitCode)}`})`,
    );
    process.exitCode = 1;
  }
}

if (import.meta.main) main();
