// Every open verifies the supplied program. Scans run a private copy checked against the same
// pin before each use, with a fresh empty working directory and separate report per invocation.

import { createHash } from "node:crypto";
import { chmodSync, constants, lstatSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, open, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { types } from "node:util";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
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
  /** Binds a saved finding to its input and rules. Required for extraction. */
  readonly scanDigest?: string;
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
  | { readonly kind: "extraction-refused" }
  | { readonly kind: "consume-failed" }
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
  scan(bytes: Uint8Array, signal?: AbortSignal): Promise<Result<readonly Finding[], ScanError>>;
}

type WriteResult = { readonly ok: boolean };
type Consume = (secret: Uint8Array) => void | WriteResult | Promise<void> | Promise<WriteResult>;

export interface TrustedScanner extends Scanner {
  /**
   * For containment only. The consumer owns its deadline and must not transfer the buffer.
   * Only the captured bytes remain during the write. They are cleared when the consumer settles.
   */
  extractSecret(bytes: Uint8Array, finding: Finding, consume: Consume): Promise<Result<void, ScanError>>;
}

/**
 * Reads the binary (absolute, no link on its path, a regular file whose SHA-256 is the
 * pinned one for this platform) and returns a scanner that runs exactly those bytes.
 */
export async function openScanner(
  options: ScannerOptions,
  engine?: Engine,
  run: typeof runEngine = runEngine,
): Promise<Result<TrustedScanner, ScanError>> {
  const limits = resolveLimits(options.limits);
  if (!limits.ok) return limits;
  if (engine) return ok(scannerFor(limits.value, engine));
  const target = gitleaksTarget(process.platform, process.arch);
  if (target === undefined) {
    return err({ kind: "unsupported-platform", platform: process.platform, arch: process.arch });
  }
  if (!isAbsolute(options.binaryPath)) return err({ kind: "binary-path-not-absolute" });
  const pin = GITLEAKS.targets[target].binarySha256;
  const binary = await readVerified(options.binaryPath, pin);
  if (!binary.ok) return binary;
  return ok(scannerFor(limits.value, { executable: () => verifiedExecutable({ bytes: binary.value, pin }), run }));
}
interface Engine {
  executable(): Promise<Result<string, ScanError>>;
  run: typeof runEngine;
}
function scannerFor(limits: ScanLimits, program: Engine): TrustedScanner {
  return {
    scan: (bytes, signal) =>
      withReport(
        program,
        bytes,
        limits,
        "scan",
        (report, digest) => parseReport(report.toString("utf8"), digest),
        signal,
      ),
    extractSecret: async (bytes, finding, consume) => {
      if (!types.isUint8Array(bytes) || bytes.byteLength === 0 || finding?.kind !== "rule") {
        return err({ kind: "extraction-refused" });
      }
      const { rule, startLine, startColumn, endLine, endColumn, scanDigest } = finding;
      if (
        typeof scanDigest !== "string" ||
        !isRule(rule) ||
        ![startLine, startColumn, endLine, endColumn].every(isPosition)
      ) {
        return err({ kind: "extraction-refused" });
      }
      const template = extractionTemplate({ rule, startLine, startColumn, endLine, endColumn });
      const match = await withReport(program, bytes, limits, { scanDigest, template }, readMatch);
      if (!match.ok) return match;
      return consumeMatch(match.value, consume);
    },
  };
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
    const info = await lstat(path);
    // A link anywhere on the path (the file or a folder above it) is refused.
    if (info.isSymbolicLink() || (await realpath(path)) !== path) return err({ kind: "binary-is-link" });
    if (!info.isFile()) return err({ kind: "binary-not-file" });
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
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

// Only the validated rule id and integer coordinates enter the template. Compare captures
// inside gitleaks so only one distinct, nonempty capture leaves it, prefixed by its byte count.
function extractionTemplate({ rule, startLine, startColumn, endLine, endColumn }: Omit<Finding, "kind">): string {
  return `{{- $capture := "" -}}
    {{- range . -}}
      {{- if and (eq .RuleID "${rule}") (eq .StartLine ${startLine}) (eq .StartColumn ${startColumn})
                 (eq .EndLine ${endLine}) (eq .EndColumn ${endColumn}) -}}
        {{- if or (not .Secret) (and $capture (ne $capture .Secret)) -}}
          {{- $capture = "" -}}
          {{- break -}}
        {{- end -}}
        {{- $capture = .Secret -}}
      {{- end -}}
    {{- end -}}
    {{- if $capture -}}{{len $capture}}\n{{$capture}}{{- end -}}`;
}

function readMatch(report: Buffer): Result<Uint8Array<ArrayBuffer>, ScanError> {
  const start = report.indexOf(0x0a) + 1;
  const length = report.length - start;
  if (start === 0 || length === 0 || !report.subarray(0, start).equals(Buffer.from(`${length}\n`))) {
    return err({ kind: "extraction-refused" });
  }
  // Give the consumer its own backing store, with no report or pooled bytes on either side.
  return ok(new Uint8Array(report.subarray(start)));
}

async function consumeMatch(secret: Uint8Array<ArrayBuffer>, consume: Consume): Promise<Result<void, ScanError>> {
  try {
    const result = await consume(secret);
    if (result !== undefined && result.ok !== true) return err({ kind: "consume-failed" });
  } catch {
    return err({ kind: "consume-failed" });
  } finally {
    if (!secret.buffer.detached) secret.fill(0);
  }
  return secret.buffer.detached ? err({ kind: "consume-failed" }) : ok(undefined);
}

// Only one binary is pinned on this platform. Create the private copy synchronously so even
// concurrent first calls share it. No input, report or configuration lives beside it.
let executableCopy: { path: string; cleanup: () => void } | undefined;
function executableFor(bytes: Buffer) {
  if (!executableCopy) {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), "platform-engine-"));
    const path = join(dir, "gitleaks");
    const cleanup = () => {
      process.off("exit", cleanup);
      if (lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) chmodSync(dir, 0o700);
      rmSync(dir, { recursive: true, force: true });
    };
    try {
      writeFileSync(path, bytes, { flag: "wx", mode: 0o500 });
      chmodSync(dir, 0o500);
    } catch (error) {
      cleanup();
      throw error;
    }
    process.once("exit", cleanup);
    executableCopy = { path, cleanup };
  }
  return executableCopy;
}

async function verifiedExecutable({ bytes, pin }: { bytes: Buffer; pin: string }): Promise<Result<string, ScanError>> {
  let copy = executableFor(bytes);
  let verified = await readVerified(copy.path, pin);
  if (!verified.ok && verified.error.kind === "binary-unreadable" && verified.error.code === "ENOENT") {
    if (executableCopy === copy) {
      executableCopy = undefined;
      copy.cleanup();
    }
    copy = executableFor(bytes);
    verified = await readVerified(copy.path, pin);
  }
  return verified.ok ? ok(copy.path) : verified;
}

async function withReport<T>(
  program: Engine,
  bytes: Uint8Array,
  limits: ScanLimits,
  request: "scan" | { readonly scanDigest: string; readonly template: string },
  read: (report: Buffer, digest: string) => Result<T, ScanError>,
  signal?: AbortSignal,
): Promise<Result<T, ScanError>> {
  if (signal?.aborted) return err({ kind: "aborted" });
  if (bytes.byteLength > limits.maxInputBytes) {
    return err({ kind: "input-too-large", size: bytes.byteLength, limit: limits.maxInputBytes });
  }
  // The checked bytes must also be the bytes sent to stdin, even if the caller reuses its buffer.
  const input = new Uint8Array(bytes);
  let root: string | undefined;
  let output: Buffer | undefined;
  try {
    let digest: string;
    try {
      digest = createHash("sha256")
        .update(JSON.stringify([GITLEAKS.version, RULES_TOML, limits.maxDecodeDepth]))
        .update(input)
        .digest("hex");
      if (request === "scan") {
        const depth = checkDecodeDepth(input, limits.maxDecodeDepth);
        if (!depth.ok) return depth;
      } else if (request.scanDigest !== digest) {
        return err({ kind: "extraction-refused" });
      }
      // mkdtemp creates the folder 0700: only this user (or the superuser) can touch what is in it.
      root = await mkdtemp(join(tmpdir(), "platform-scan-"));
      // An empty working folder: no .gitleaks.toml or .gitleaksignore can be picked up from it.
      const cwd = join(root, "work");
      await chmod(root, 0o700);
      await mkdir(cwd, { mode: 0o700 });
      const template = join(root, "capture.tmpl");
      if (request !== "scan") {
        await writeFile(template, request.template, { flag: "wx", mode: 0o400 });
      }
      const executable = await program.executable();
      if (!executable.ok) return executable;
      const report = await program.run({
        ...(signal && { signal }),
        executable: executable.value,
        args: [
          "stdin",
          "--no-banner",
          "--no-color",
          "--log-level=fatal",
          ...(request === "scan"
            ? ["--redact=100", "--report-format=json"]
            : ["--redact=0", "--report-format=template", `--report-template=${template}`]),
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
        input,
        timeoutMs: limits.timeoutMs,
        maxOutputBytes: limits.maxReportBytes,
      });
      if (!report.ok) return report;
      output = report.value;
    } finally {
      input.fill(0);
      if (root !== undefined) await rm(root, { recursive: true, force: true });
    }
    return read(output, digest);
  } catch (error) {
    return err({ kind: "workspace-failed", code: errorCode(error) });
  } finally {
    output?.fill(0);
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

/** Whether `bytes`, taken alone, exceed the default decoding depth or budget. */
export function exceedsDecodeDepth(bytes: Uint8Array): boolean {
  return !checkDecodeDepth(bytes, DEFAULT_LIMITS.maxDecodeDepth).ok;
}

/** Keeps only the rule id and location of each entry; the values gitleaks reports are dropped. */
function parseReport(text: string, scanDigest: string): Result<readonly Finding[], ScanError> {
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
      !isRule(rule) ||
      !isPosition(startLine) ||
      !isPosition(startColumn) ||
      !isPosition(endLine) ||
      !isPosition(endColumn)
    ) {
      return err({ kind: "report-malformed" });
    }
    findings.push({ kind: "rule", rule, startLine, startColumn, endLine, endColumn, scanDigest });
  }
  return ok(dedupe(findings.sort(compareFindings)));
}

function field(record: object, key: string): unknown {
  return Object.hasOwn(record, key) ? Reflect.get(record, key) : undefined;
}

function isRule(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(value);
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
