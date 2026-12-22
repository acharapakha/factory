// The gitleaks-backed scanner. The binary is the pinned release, checked by SHA-256 before
// use and refused when it is a link; the input goes in on stdin; the report comes back on
// stdout with every value redacted, and only rule ids and locations are kept from it.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdtemp, open, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { err, ok, type Result } from "@acharapakha/factory-kernel";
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
  | { readonly kind: "unsupported-platform"; readonly platform: string; readonly arch: string }
  | { readonly kind: "binary-path-not-absolute" }
  | { readonly kind: "binary-is-link" }
  | { readonly kind: "binary-not-file" }
  | { readonly kind: "binary-unreadable"; readonly code: string }
  | { readonly kind: "binary-checksum-mismatch" }
  | { readonly kind: "binary-changed" }
  | { readonly kind: "input-too-large"; readonly size: number; readonly limit: number }
  | { readonly kind: "limit-out-of-range"; readonly limit: keyof ScanLimits }
  | { readonly kind: "timeout"; readonly limitMs: number }
  | { readonly kind: "report-too-large"; readonly limit: number }
  | { readonly kind: "engine-failed"; readonly exitCode: number | null; readonly signal: string | null }
  | { readonly kind: "report-malformed" }
  | { readonly kind: "spawn-failed"; readonly code: string };

export interface ScanLimits {
  /** Largest input accepted, in bytes. */
  readonly maxInputBytes: number;
  /** Wall-clock limit for one scan; the engine is killed when it passes. */
  readonly timeoutMs: number;
  /** Largest report read back, in bytes; a larger one fails the scan. */
  readonly maxReportBytes: number;
  /** How deep gitleaks decodes encoded text (base64, hex, percent) inside the input. */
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

export interface ScannerOptions {
  /** Absolute path of the pinned gitleaks binary for this platform; no link anywhere on it. */
  readonly binaryPath: string;
  readonly limits?: Partial<ScanLimits>;
}

export interface Scanner {
  /** Scans `bytes` with the factory rules. Same bytes, same findings, in the same order. */
  scan(bytes: Uint8Array): Promise<Result<readonly Finding[], ScanError>>;
}

interface BinaryIdentity {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
}

/**
 * Checks the binary (absolute, no link on its path, a regular file whose SHA-256 is the
 * pinned one for this platform) and returns a scanner bound to it. Each scan rechecks
 * that the file is still the one that was hashed.
 */
export async function openScanner(options: ScannerOptions): Promise<Result<Scanner, ScanError>> {
  const limits = resolveLimits(options.limits);
  if (!limits.ok) return limits;
  const target = gitleaksTarget(process.platform, process.arch);
  if (target === undefined)
    return err({ kind: "unsupported-platform", platform: process.platform, arch: process.arch });
  const path = options.binaryPath;
  if (!isAbsolute(path)) return err({ kind: "binary-path-not-absolute" });
  const verified = await verifyBinary(path, GITLEAKS.targets[target].binarySha256);
  if (!verified.ok) return verified;
  const identity = verified.value;
  return ok({
    scan: async (bytes) => {
      if (bytes.byteLength > limits.value.maxInputBytes) {
        return err({ kind: "input-too-large", size: bytes.byteLength, limit: limits.value.maxInputBytes });
      }
      const current = await identify(path);
      if (!current.ok) return current;
      if (!sameIdentity(identity, current.value)) return err({ kind: "binary-changed" });
      return runGitleaks(path, bytes, limits.value);
    },
  });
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

async function identify(path: string): Promise<Result<BinaryIdentity, ScanError>> {
  try {
    // A link anywhere on the path (the file or a folder above it) is refused.
    if ((await realpath(path)) !== path) return err({ kind: "binary-is-link" });
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) return err({ kind: "binary-is-link" });
    if (!stat.isFile()) return err({ kind: "binary-not-file" });
    return ok({ dev: stat.dev, ino: stat.ino, size: stat.size, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs });
  } catch (error) {
    return err({ kind: "binary-unreadable", code: errorCode(error) });
  }
}

async function verifyBinary(path: string, expectedSha256: string): Promise<Result<BinaryIdentity, ScanError>> {
  const before = await identify(path);
  if (!before.ok) return before;
  let digest: string;
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const hash = createHash("sha256");
      for await (const chunk of handle.createReadStream({ autoClose: false })) {
        if (!Buffer.isBuffer(chunk)) throw new TypeError("expected a Buffer chunk");
        hash.update(chunk);
      }
      digest = hash.digest("hex");
    } finally {
      await handle.close();
    }
  } catch (error) {
    return err({ kind: "binary-unreadable", code: errorCode(error) });
  }
  if (digest !== expectedSha256) return err({ kind: "binary-checksum-mismatch" });
  const after = await identify(path);
  if (!after.ok) return after;
  if (!sameIdentity(before.value, after.value)) return err({ kind: "binary-changed" });
  return ok(after.value);
}

function sameIdentity(a: BinaryIdentity, b: BinaryIdentity): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
}

async function runGitleaks(
  binary: string,
  bytes: Uint8Array,
  limits: ScanLimits,
): Promise<Result<readonly Finding[], ScanError>> {
  // An empty working folder: no .gitleaks.toml or .gitleaksignore can be picked up from it.
  const cwd = await mkdtemp(join(tmpdir(), "platform-scan-"));
  try {
    return await new Promise((resolve) => {
      const child = spawn(
        binary,
        [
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
        {
          cwd,
          // Nothing from the caller's environment (no proxy, no home, no other config).
          env: { GITLEAKS_CONFIG_TOML: RULES_TOML },
          stdio: ["pipe", "pipe", "ignore"],
          windowsHide: true,
        },
      );
      const chunks: Buffer[] = [];
      let size = 0;
      let failure: ScanError | undefined;
      const fail = (error: ScanError): void => {
        failure ??= error;
        child.kill("SIGKILL");
      };
      const timer = setTimeout(() => fail({ kind: "timeout", limitMs: limits.timeoutMs }), limits.timeoutMs);
      child.stdout.on("data", (chunk: Buffer) => {
        size += chunk.byteLength;
        if (size > limits.maxReportBytes) fail({ kind: "report-too-large", limit: limits.maxReportBytes });
        else chunks.push(chunk);
      });
      // The engine may exit before reading all of stdin; the exit status decides the outcome.
      child.stdin.on("error", () => {});
      child.on("error", (error) => {
        clearTimeout(timer);
        resolve(err(failure ?? { kind: "spawn-failed", code: errorCode(error) }));
      });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        if (failure !== undefined) resolve(err(failure));
        else if (code !== 0) resolve(err({ kind: "engine-failed", exitCode: code, signal }));
        else resolve(parseReport(Buffer.concat(chunks).toString("utf8")));
      });
      child.stdin.end(bytes);
    });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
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
