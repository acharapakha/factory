// This job finds secrets that get into a change by accident.
// It is no defence against someone who hides one on purpose, since they could encode it.
//
// Limits:
// - We can miss lines restored from one side of a conflict and removed before the final tree.
//   Those lines were already published in an ancestor of the base.
// - Git may omit a file's text (binary or -diff). Gitleaks stdin takes no filename,
//   so path-specific rules cannot match it. We check key-store names ourselves.
// - Gitleaks can miss a failure of its own git log. We check the same command just before it runs.
//
//   node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { GITLEAKS, gitleaksTarget } from "../packages/platform/scan/src/pin.ts";
import { RULES_TOML } from "../packages/platform/scan/src/rules.ts";

// Gitleaks 8.30.1 checks the first read (sources/file.go, defaultBufferSize) for binary
// signatures while the line count is zero. Keep that read entirely neutral, even on a short pipe read.
const STDIN_PREFIX = Buffer.alloc(100_000, 0x0a);
const SAFE_REV = /^(?!-)[^\s\0]+$/;
const ZERO_SHA = /^0+$/;
const EMPTY_BLOB = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391";
const FORBIDDEN_FILE = /(?:^|\/)\.gitleaks(?:ignore|\.toml)$/;
const KEY_STORE = /\.(?:p12|pfx|jks|keystore)$/i;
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
  | "unexpected_scanner_rules"
  | "invalid_revision"
  | "shallow_repository"
  | "unreadable_range"
  | "empty_range"
  | "ignore_file_forbidden"
  | "key_store_forbidden"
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

// Extending the defaults can only add to their global exclusions. Use the embedded
// config/gitleaks.toml from the pinned release and check its exact contents before editing.
function diffRules(binary: Buffer): { config: string } | ScanCode {
  const start = binary.indexOf("# This file has been auto-generated. Do not edit manually.");
  const defaults = binary.subarray(start, start + 97_731);
  const sha = createHash("sha256").update(defaults).digest("hex");
  if (sha !== "e163e53b9e7e8a8511e77271e2b323ed057759542a6d988258afe3a1fa329caf") return "unexpected_scanner_rules";
  const config = defaults
    .toString()
    .replace("regexes = [", "[[allowlists]]\nregexes = [")
    .replace(
      "[allowlist]",
      `[[allowlists]]
targetRules = ["generic-api-key"]
# Command UUID shared by database and workflow tests.
regexes = ["^0b0f6c1e-0c7c-5d1c-9d53-3d1f5a4a7c11$"]`,
    )
    // Two GitHub token rules also exclude the Octokit README.
    .replaceAll(/\[\[rules\.allowlists\]\]\npaths = \[\n.*@octokit.*\n\]/g, "");
  return { config: config + RULES_TOML.slice(RULES_TOML.indexOf("[[rules]]")) };
}

/** Verifies the pinned binary and returns its rules for this job. */
export function verifyScannerBinary(binaryPath: string): ScanCode | { config: string } {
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
      const binary = fs.readFileSync(fd);
      const sha = createHash("sha256").update(binary).digest("hex");
      return sha === GITLEAKS.targets[target].binarySha256 ? diffRules(binary) : "binary_checksum_mismatch";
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
    if (ZERO_SHA.test(newSha) || newSha === oldSha) continue;
    if (KEY_STORE.test(path)) return "key_store_forbidden";
    if (newSha === EMPTY_BLOB) continue;
    if (newMode === "160000") return "unscanned_change";
    const [added, deleted] = [entry.slice(0, t1), entry.slice(t1 + 1, t2)];
    if (added === "-" || (added === "0" && deleted === "0")) omitted.add(newSha);
    else if (!/^[1-9]\d*$/.test(added) && !(added === "0" && /^[1-9]\d*$/.test(deleted))) return "unscanned_change";
  }
  return [...omitted];
}

// Gitleaks looks ahead 25,000 bytes for a blank line. Split long lines into
// 24 KiB windows with 4 KiB of overlap so tokens at a cut survive intact.
function stdinInput(bytes: Buffer): Buffer {
  const parts: Buffer[] = [STDIN_PREFIX];
  let from = 0;
  for (let line = 0; line + 32 * 1024 < bytes.length; ) {
    const newline = bytes.indexOf(10, line);
    const end = newline < 0 ? bytes.length : newline;
    if (end - line > 32 * 1024) {
      for (let cut = line + 24 * 1024; cut < end; cut += 20 * 1024) {
        parts.push(bytes.subarray(from, cut), Buffer.from("\n\n"));
        from = cut - 4096;
      }
    }
    line = end + 1;
  }
  return Buffer.concat([...parts, bytes.subarray(from)]);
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
  readonly git?: (args: readonly string[], cwd: string, env: NodeJS.ProcessEnv, discard: boolean) => Buffer;
}): ScanResult {
  const { base, head, binaryPath } = options;
  let repo = options.cwd;
  if (!SAFE_REV.test(base) || !SAFE_REV.test(head) || ZERO_SHA.test(base) || ZERO_SHA.test(head)) {
    return fail("invalid_revision");
  }
  const rules = options.verifyBinary === false ? { config: RULES_TOML } : verifyScannerBinary(binaryPath);
  if (typeof rules === "string") return fail(rules);

  // Gitleaks starts Git itself. Both invocations must see the same settings and objects.
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "core.fsmonitor",
    GIT_CONFIG_VALUE_0: "false",
    GIT_NO_REPLACE_OBJECTS: "1",
    GITLEAKS_CONFIG_TOML: rules.config,
  };
  const gitBuf = (args: readonly string[], discard = false): Buffer => {
    if (options.git) return options.git(args, repo, env, discard);
    const result = spawnSync("git", args, {
      cwd: repo,
      env,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", discard ? "ignore" : "pipe", "pipe"],
    });
    // A failed remerge can omit the patch, write a diagnostic and still exit zero.
    if (result.error || result.status !== 0 || result.stderr.length > 0) throw new Error("git_failed");
    return result.stdout ?? Buffer.alloc(0);
  };
  const git = (args: readonly string[]): string => gitBuf(args).toString("utf8");

  let commits = 0;
  try {
    if (git(["rev-parse", "--is-shallow-repository"]).trim() === "true") return fail("shallow_repository");
    repo = git(["rev-parse", "--show-toplevel"]).slice(0, -1);
    let baseSha: string;
    let headSha: string;
    try {
      baseSha = git(["rev-parse", "--verify", `${base}^{commit}`]).trim();
      headSha = git(["rev-parse", "--verify", `${head}^{commit}`]).trim();
      git(["merge-base", "--is-ancestor", baseSha, headSha]);
    } catch {
      return fail("unreadable_range");
    }

    const range = `${baseSha}..${headSha}`;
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
      // A conflict resolved by keeping one side can restore lines without adding them in
      // the remerge patch. Give the head tree a single parent (base) for the net diff.
      // All writes, including remerge scratch objects, stay outside the repository.
      const objects = git(["rev-parse", "--path-format=absolute", "--git-path", "objects"]).slice(0, -1);
      env.GIT_ALTERNATE_OBJECT_DIRECTORIES = JSON.stringify(objects);
      env.GIT_OBJECT_DIRECTORY = workDir;
      const identity = ["-c", "user.name=Scanner", "-c", "user.email=scanner@example.invalid"];
      const net = git([...identity, "commit-tree", `${headSha}^{tree}`, "-p", baseSha, "-m", "Net changes"]).trim();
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
      // Include the single-parent net commit in the first group only.
      for (const mode of [
        ["--max-parents=2", "--remerge-diff", range, net],
        ["--min-parents=3", "--diff-merges=separate", range],
      ]) {
        const opts = [
          "--root",
          "--no-renames",
          "--no-color",
          "--no-textconv",
          "--no-ext-diff",
          "--ignore-submodules=none",
          "--no-relative",
          "--encoding=UTF-8",
          "--no-show-signature",
          "--no-notes",
          "--no-decorate",
          "--default-prefix",
          ...mode,
          "--",
        ];
        const inspected = inspectChanges(
          git(["log", "--format=", "--raw", "--no-abbrev", "-z", ...opts]),
          git(["log", "--format=", "--numstat", "-z", ...opts]),
        );
        if (typeof inspected === "string") return fail(inspected, commits);
        for (const sha of inspected) omitted.add(sha);

        // Preflight the exact patch command from Gitleaks' sources/git.go, including stderr.
        const patch = ["--format=medium", ...opts];
        gitBuf(["log", "-p", "-U0", ...patch], true);
        const args = ["git", ...common, `--log-opts=${patch.join(" ")}`, repo];
        const diffRun = run(binaryPath, args, { cwd: workDir, env });
        if (bad(diffRun)) return fail("diff_scan_failed", commits, diffRun.status);
      }

      const stdin = (bytes: Buffer) =>
        run(binaryPath, ["stdin", ...common], { cwd: workDir, env, input: stdinInput(bytes) });
      const messages = gitBuf(["log", "--encoding=UTF-8", "--no-show-signature", "--format=%B", range]);
      const msgRun = stdin(messages);
      if (bad(msgRun)) return fail("message_scan_failed", commits, msgRun.status);
      for (const sha of omitted) {
        const blobRun = stdin(gitBuf(["cat-file", "blob", sha]));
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

export function runSecurityCli(
  args: readonly string[],
  cwd: string,
  scan: typeof scanDiff = scanDiff,
): { status: 0 | 1; stdout: string; stderr: string } {
  const [command, ...rest] = args;
  const flag = (name: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const [base, head, binaryPath] = [flag("--base"), flag("--head") ?? "HEAD", flag("--scanner")];
  if (command !== "scan-diff" || !base || !binaryPath) {
    return {
      status: 1,
      stdout: "",
      stderr: "Usage: node scripts/security.ts scan-diff --base <rev> --head <rev> --scanner <binary>\n",
    };
  }
  const result = scan({ cwd, base, head, binaryPath });
  if (result.ok) return { status: 0, stdout: `security: clean (${result.commits} commits)\n`, stderr: "" };
  return {
    status: 1,
    stdout: "",
    stderr: `security: failed (${result.code}${result.exitCode === undefined ? "" : `, exit ${String(result.exitCode)}`})\n`,
  };
}

if (import.meta.main) {
  const { status, stdout, stderr } = runSecurityCli(process.argv.slice(2), process.cwd());
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  if (status !== 0) process.exitCode = status;
}
