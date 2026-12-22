// The gitleaks-backed scanner. At open, the binary is read once through a descriptor that
// refuses links, and its SHA-256 checked against the pin. Each scan writes those verified bytes
// into a fresh private (0700) folder and runs that copy, so what runs is what was hashed: no
// later change to the original path can swap it. The input goes in on stdin; the report comes
// back on stdout with every value redacted, and only rule ids and locations are kept from it.

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, open, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
import { decodeViews } from "./decode.ts";
import { type EngineError, runEngine } from "./engine.ts";
import { GITLEAKS, gitleaksTarget } from "./pin.ts";
import { RULES_TOML } from "./rules.ts";

/** A secret gitleaks found: its rule and where it is. Never the value. */
export interface Finding {
  readonly kind: "rule";
  /** The gitleaks rule id, such as `anthropic-oauth-token` or `jwt`. */
  readonly rule: string;
  /** 1-based lines and columns, as gitleaks reports them. */
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export type ScanError =
  | EngineError
  | { readonly kind: "unsupported-platform"; readonly platform: string; readonly arch: string }
  | { readonly kind: "binary-path-not-absolute" }
  | { readonly kind: "binary-is-link" }
  | { readonly kind: "binary-not-file" }
  | { readonly kind: "binary-too-large"; readonly limit: number }
  | { readonly kind: "binary-unreadable"; readonly code: string }
  | { readonly kind: "binary-checksum-mismatch" }
  | { readonly kind: "input-too-large"; readonly size: number; readonly limit: number }
  | { readonly kind: "limit-out-of-range"; readonly limit: keyof ScanLimits }
  | { readonly kind: "decode-depth-exceeded"; readonly limit: number }
  | { readonly kind: "decode-budget-exceeded"; readonly limit: number }
  | { readonly kind: "report-malformed" }
  | { readonly kind: "workspace-failed"; readonly code: string };

export interface ScanLimits {
  /** Largest input accepted, in bytes. */
  readonly maxInputBytes: number;
  /** Wall-clock limit for one engine run; the engine is killed when it passes. */
  readonly timeoutMs: number;
  /** Largest report read back, in bytes; a larger one fails the scan. */
  readonly maxReportBytes: number;
  /**
   * Layers of encoding (base64, hex, percent) undone inside the input. Input that still
   * decodes to printable text one layer further fails the scan rather than passing unscanned.
   */
  readonly maxDecodeDepth: number;
}

export const DEFAULT_LIMITS: ScanLimits = {
  maxInputBytes: 8 * 1024 * 1024,
  timeoutMs: 15_000,
  maxReportBytes: 4 * 1024 * 1024,
  maxDecodeDepth: 2,
};

/** The highest value a caller may set for each limit. */
export const LIMIT_CEILINGS: ScanLimits = {
  maxInputBytes: 64 * 1024 * 1024,
  timeoutMs: 120_000,
  maxReportBytes: 32 * 1024 * 1024,
  maxDecodeDepth: 5,
};

/** The decoded views of one input may hold this many times its size (plus 1 MiB) in all. */
const DECODE_BUDGET_FACTOR = 8;
/** gitleaks is about 20 MiB; anything far larger is not the pinned binary. */
const MAX_BINARY_BYTES = 128 * 1024 * 1024;

export interface ScannerOptions {
  /** Absolute path of the pinned gitleaks binary for this platform; no link anywhere on it. */
  readonly binaryPath: string;
  readonly limits?: Partial<ScanLimits>;
}

export interface Scanner {
  /** Scans `bytes` with the factory rules. Same bytes, same findings, in the same order. */
  scan(bytes: Uint8Array): Promise<Result<readonly Finding[], ScanError>>;
}

/**
 * Reads the binary (absolute, no link on its path, a regular file whose SHA-256 is the
 * pinned one for this platform) and returns a scanner that runs exactly those bytes.
 */
export async function openScanner(options: ScannerOptions): Promise<Result<Scanner, ScanError>> {
  const limits = resolveLimits(options.limits);
  if (!limits.ok) return limits;
  const target = gitleaksTarget(process.platform, process.arch);
  if (target === undefined) {
    return err({ kind: "unsupported-platform", platform: process.platform, arch: process.arch });
  }
  if (!isAbsolute(options.binaryPath)) return err({ kind: "binary-path-not-absolute" });
  const binary = await readVerified(options.binaryPath, GITLEAKS.targets[target].binarySha256);
  if (!binary.ok) return binary;
  return ok({ scan: (bytes) => scan(binary.value, bytes, limits.value) });
}

function resolveLimits(given: Partial<ScanLimits> | undefined): Result<ScanLimits, ScanError> {
  const limits: ScanLimits = { ...DEFAULT_LIMITS, ...given };
  const keys: readonly (keyof ScanLimits)[] = ["maxInputBytes", "timeoutMs", "maxReportBytes", "maxDecodeDepth"];
  for (const key of keys) {
    const value = limits[key];
    const floor = key === "maxDecodeDepth" ? 0 : 1;
    if (!Number.isSafeInteger(value) || value < floor || value > LIMIT_CEILINGS[key]) {
      return err({ kind: "limit-out-of-range", limit: key });
    }
  }
  return ok(limits);
}

async function readVerified(path: string, expectedSha256: string): Promise<Result<Buffer, ScanError>> {
  try {
    // A link anywhere on the path (the file or a folder above it) is refused.
    if ((await realpath(path)) !== path) return err({ kind: "binary-is-link" });
    if ((await lstat(path)).isSymbolicLink()) return err({ kind: "binary-is-link" });
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) return err({ kind: "binary-not-file" });
      if (stat.size > MAX_BINARY_BYTES) return err({ kind: "binary-too-large", limit: MAX_BINARY_BYTES });
      const bytes = await handle.readFile();
      // The bytes that were hashed are the bytes that will run.
      if (createHash("sha256").update(bytes).digest("hex") !== expectedSha256) {
        return err({ kind: "binary-checksum-mismatch" });
      }
      return ok(bytes);
    } finally {
      await handle.close();
    }
  } catch (error) {
    return err({ kind: "binary-unreadable", code: errorCode(error) });
  }
}

async function scan(
  binary: Buffer,
  bytes: Uint8Array,
  limits: ScanLimits,
): Promise<Result<readonly Finding[], ScanError>> {
  if (bytes.byteLength > limits.maxInputBytes) {
    return err({ kind: "input-too-large", size: bytes.byteLength, limit: limits.maxInputBytes });
  }
  const depth = checkDecodeDepth(bytes, limits.maxDecodeDepth);
  if (!depth.ok) return depth;
  let root: string;
  try {
    // mkdtemp creates the folder 0700: only this user (or the superuser) can touch what is in it.
    root = await mkdtemp(join(tmpdir(), "platform-scan-"));
  } catch (error) {
    return err({ kind: "workspace-failed", code: errorCode(error) });
  }
  try {
    const executable = join(root, "gitleaks");
    // An empty working folder: no .gitleaks.toml or .gitleaksignore can be picked up from it.
    const cwd = join(root, "work");
    try {
      await chmod(root, 0o700);
      await writeFile(executable, binary, { flag: "wx", mode: 0o500 });
      await mkdir(cwd, { mode: 0o700 });
    } catch (error) {
      return err({ kind: "workspace-failed", code: errorCode(error) });
    }
    const report = await runEngine({
      executable,
      args: [
        "stdin",
        "--no-banner",
        "--no-color",
        "--log-level=fatal",
        "--redact=100",
        "--report-format=json",
        "--report-path=-",
        "--exit-code=0",
        // Untrusted input must not be able to exempt itself with a `gitleaks:allow` comment.
        "--ignore-gitleaks-allow",
        `--gitleaks-ignore-path=${cwd}`,
        `--max-decode-depth=${limits.maxDecodeDepth}`,
        "--max-archive-depth=0",
      ],
      cwd,
      // Nothing from the caller's environment (no proxy, no home, no other config).
      env: { GITLEAKS_CONFIG_TOML: RULES_TOML },
      input: bytes,
      timeoutMs: limits.timeoutMs,
      maxOutputBytes: limits.maxReportBytes,
    });
    if (!report.ok) return report;
    return parseReport(report.value.toString("utf8"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/** Fails when the input still decodes to printable text one layer past the limit. */
function checkDecodeDepth(bytes: Uint8Array, maxDepth: number): Result<null, ScanError> {
  const budget = DECODE_BUDGET_FACTOR * bytes.byteLength + 1024 * 1024;
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  const views = decodeViews(text, maxDepth + 1, budget);
  if (!views.ok) return views;
  if (views.value.some((view) => view.depth === maxDepth + 1 && view.printableSegments > 0)) {
    return err({ kind: "decode-depth-exceeded", limit: maxDepth });
  }
  return ok(null);
}

/** Keeps only the rule id and location of each entry; the values gitleaks reports are dropped. */
function parseReport(text: string): Result<readonly Finding[], ScanError> {
  if (text.trim() === "") return ok([]);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return err({ kind: "report-malformed" });
  }
  if (!Array.isArray(parsed)) return err({ kind: "report-malformed" });
  const findings: Finding[] = [];
  for (const entry of parsed) {
    const record: unknown = entry;
    if (typeof record !== "object" || record === null) return err({ kind: "report-malformed" });
    const rule = field(record, "RuleID");
    const startLine = field(record, "StartLine");
    const startColumn = field(record, "StartColumn");
    const endLine = field(record, "EndLine");
    const endColumn = field(record, "EndColumn");
    if (
      typeof rule !== "string" ||
      !/^[A-Za-z0-9._-]{1,128}$/.test(rule) ||
      !isPosition(startLine) ||
      !isPosition(startColumn) ||
      !isPosition(endLine) ||
      !isPosition(endColumn)
    ) {
      return err({ kind: "report-malformed" });
    }
    findings.push({ kind: "rule", rule, startLine, startColumn, endLine, endColumn });
  }
  return ok(dedupe(findings.sort(compareFindings)));
}

function field(record: object, key: string): unknown {
  return Object.hasOwn(record, key) ? Reflect.get(record, key) : undefined;
}

function isPosition(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function compareFindings(a: Finding, b: Finding): number {
  return (
    a.startLine - b.startLine ||
    a.startColumn - b.startColumn ||
    a.endLine - b.endLine ||
    a.endColumn - b.endColumn ||
    (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0)
  );
}

function dedupe(sorted: Finding[]): readonly Finding[] {
  return sorted.filter(
    (finding, index) => index === 0 || compareFindings(sorted.at(index - 1) ?? finding, finding) !== 0,
  );
}

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return "UNKNOWN";
}
