import { createHash } from "node:crypto";
import type {
  ContainerRuntime,
  ContainerRuntimeResult,
  ContainerScope,
  ExecHandle,
  ExecSpec,
} from "@acharapakha/factory-ports/container-runtime";

import { record } from "./transport.ts";

// Both modules come from the host. Node loads the hook in the test child and the reporter in its parent.
// A plan alone counts subtests and a missed plan is itself a failure. Record the actual call on both paths.
const hook = `
import { beforeEach, afterEach } from "node:test";
import { getCallSites } from "node:util";
let assertion;
beforeEach(t => {
  t.plan(1);
  const equal = t.assert.strictEqual;
  t.assert.strictEqual = (...args) => {
    const site = getCallSites(2)[1];
    let passed = false;
    try {
      equal(...args);
      passed = true;
    } finally {
      assertion = { file: site.scriptName, line: site.lineNumber, column: site.columnNumber, passed };
    }
  };
});
afterEach(t => {
  if (!assertion) throw Error();
  t.diagnostic(JSON.stringify(assertion));
});`;

interface ReporterEvent {
  readonly type: string;
  readonly data: {
    readonly file?: string;
    readonly name?: string;
    readonly skip?: boolean;
    readonly todo?: boolean;
    readonly nesting?: number;
    readonly details?: {
      readonly type?: string;
      readonly error?: {
        readonly failureType?: string;
        readonly cause?: { readonly code?: string; readonly operator?: string };
      };
    };
    readonly message?: string;
    readonly counts?: { readonly tests: number };
    readonly success?: boolean;
  };
}

interface ReporterAssertion {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly passed: boolean;
}

// This function is also shipped as a standalone Node reporter, so it has no module dependencies.
// No log text, stack, expected or actual value is sent back.
export async function* reproductionReporter(
  events: AsyncIterable<ReporterEvent>,
  setExitCode: (code: number) => void = (code) => {
    process.exitCode = code;
  },
) {
  let test: { name?: string | undefined; file?: string | undefined; passed: boolean } | undefined;
  let assertion: ReporterAssertion | undefined;
  let summary: ReporterEvent["data"] | undefined;
  let fileSummary: ReporterEvent["data"] | undefined;
  let invalid = false;
  for await (const { type, data } of events) {
    if (invalid) continue;
    if (type === "test:stdout" || type === "test:stderr") invalid = true;
    if (type === "test:pass" || type === "test:fail") {
      if (test || data.skip || data.todo || data.nesting || data.details?.type !== "test") invalid = true;
      const passed = type === "test:pass";
      const error = data.details?.error;
      if (
        !passed &&
        (error?.failureType !== "testCodeFailure" ||
          error.cause?.code !== "ERR_ASSERTION" ||
          error.cause.operator !== "strictEqual")
      )
        invalid = true;
      test = { name: data.name, file: data.file, passed };
    }
    if (type === "test:diagnostic" && data.file) {
      if (assertion !== undefined) invalid = true;
      try {
        assertion = JSON.parse(data.message ?? "");
      } catch {
        invalid = true;
      }
    }
    if (type === "test:summary") {
      if (data.counts?.tests !== 1 || (data.file ? fileSummary : summary)) invalid = true;
      if (data.file) fileSummary = data;
      else summary = data;
    }
  }
  // An early exit can look like a passing file. Require the child summary as well as the parent's.
  if (
    invalid ||
    !test ||
    !assertion ||
    !fileSummary ||
    fileSummary.file !== test.file ||
    fileSummary.success !== test.passed ||
    summary?.success !== test.passed ||
    assertion.passed !== test.passed ||
    assertion.file !== `file://${test.file}`
  ) {
    setExitCode(2);
    return;
  }
  yield JSON.stringify({ ...test, line: assertion.line, column: assertion.column });
}

const moduleUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const command = [
  "node",
  "--test",
  `--import=${moduleUrl(hook)}`,
  `--test-reporter=${moduleUrl(`export default (events) => (${reproductionReporter.toString()})(events);`)}`,
];

interface Test {
  readonly path: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal | undefined;
  readonly clean: (bytes: Uint8Array) => Promise<boolean>;
}
interface Options extends Test {
  readonly runtime: ContainerRuntime;
  readonly scope: Extract<ContainerScope, { kind: "sandbox" }>;
  readonly image: string;
}

async function observe(exec: ExecHandle, abort: AbortController, expected: string, { clean }: Test) {
  const chunks: Uint8Array[] = [];
  let length = 0;
  async function drain(stream: AsyncIterable<Uint8Array>, errors: boolean) {
    for await (const chunk of stream) {
      length += chunk.length;
      // Bound the bytes retained on the host even when output bypasses the reporter.
      if (errors || length > 4096) abort.abort();
      else chunks.push(chunk);
    }
  }
  const [end] = await Promise.all([exec.wait(), drain(exec.stdout, false), drain(exec.stderr, true)]);
  // A memory kill can interrupt the run after it has already printed a result.
  if (abort.signal.aborted || !end.ok || end.value.oomKilledDuringExec !== false) return;
  const bytes = Buffer.concat(chunks);
  if (!bytes.length) return;
  if (!(await clean(bytes))) return "withheld";
  const result: unknown = JSON.parse(bytes.toString());
  if (!record(result)) return;
  const { name, line, column, file, passed } = result;
  if (JSON.stringify({ name, file, passed, line, column }) !== bytes.toString()) return;
  if (
    file !== expected ||
    typeof name !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,95}$/.test(name) ||
    typeof line !== "number" ||
    !Number.isSafeInteger(line) ||
    line < 1 ||
    typeof column !== "number" ||
    !Number.isSafeInteger(column) ||
    column < 1 ||
    typeof passed !== "boolean" ||
    end.value.exitCode !== (passed ? 0 : 1)
  )
    return;
  return { name, line, column, passed };
}

const refused = (reason: "cleanup_failed" | "timeout" | "withheld" | "inconclusive" | "unavailable") =>
  ({ kind: "refused", reason }) as const;

// Even on a lost create reply, recover the full ID for cleanup. Never use a recovered run for evidence.
async function createdId<T extends { id: string }>(
  created: ContainerRuntimeResult<T>,
  reconcile: () => Promise<ContainerRuntimeResult<T | null>>,
) {
  const found = created.ok ? created : await reconcile();
  if (!found.ok) throw new Error("Cannot confirm cleanup");
  return found.value?.id;
}

/** The caller prepared this run's private folders. Nothing else joins its network, including the proxy. */
export async function runReproduction(options: Options) {
  try {
    await using cleanup = new AsyncDisposableStack();
    return await execute(options, cleanup);
  } catch {
    return refused("cleanup_failed");
  }
}

async function execute(options: Options, cleanup: AsyncDisposableStack) {
  const { runtime, scope, image, signal } = options;
  const { projectId, runId } = scope;
  const network = { kind: "sandbox-network", projectId, runId } as const;
  const net = await runtime.createNetwork({ scope: network, operationId: runId });
  const networkId = await createdId(net, () => runtime.reconcileNetwork(runId, network));
  if (!networkId) return refused("unavailable");
  cleanup.defer(async () => {
    if (!(await runtime.removeNetwork(networkId, network)).ok) throw new Error("Network removal failed");
  });
  if (!net.ok || signal?.aborted) return refused("unavailable");
  const box = await runtime.createSandbox({
    operationId: runId,
    scope,
    networkId,
    image,
    profileClass: "sandbox-base",
    provider: "claude",
    workspace: "read_only_clone",
    temporaryHome: true,
    env: {},
  });
  const id = await createdId(box, () => runtime.reconcileContainer(runId, scope));
  if (!id) return refused("unavailable");
  cleanup.defer(async () => {
    await runtime.stop(id, scope, { timeoutMs: 0 });
    if (!(await runtime.remove(id, scope)).ok) throw new Error("Sandbox removal failed");
  });
  if (!box.ok || signal?.aborted || !(await runtime.start(id, scope)).ok || signal?.aborted)
    return refused("unavailable");
  const inBox = (spec: ExecSpec) => runtime.exec(id, scope, { ...spec, stopTimeoutMs: 0 });
  return runTest(inBox, "/workspace", box.value.imageId, options);
}

/**
 * Runs the one test at `path` below `root` through `exec`, in a sandbox that the caller made and removes.
 * `identity` names what ran it, so that only runs of the same kind can be compared.
 */
export async function runTest(
  exec: (spec: ExecSpec) => Promise<ContainerRuntimeResult<ExecHandle>>,
  root: string,
  identity: string,
  options: Test,
  /** Time that the sandbox takes before the test starts. It is not part of what is compared. */
  startMs = 0,
) {
  const { path, timeoutMs, signal } = options;
  const file = `${root}/${path}`;
  const abort = new AbortController();
  const timeout = AbortSignal.timeout(timeoutMs + startMs);

  const run = await exec({
    argv: [...command, "--", file],
    workdir: root,
    signal: AbortSignal.any([abort.signal, timeout, ...(signal ? [signal] : [])]),
  });
  if (!run.ok) return refused(timeout.aborted ? "timeout" : "unavailable");
  const seen = await observe(run.value, abort, file, options).catch(() => undefined);
  if (timeout.aborted) return refused("timeout");
  if (!seen) return refused("inconclusive");
  if (seen === "withheld") return refused(seen);
  const config = JSON.stringify([command, identity, timeoutMs]);
  const runnerDigest = `sha256:${createHash("sha256").update(config).digest("hex")}`;
  return { kind: "observed" as const, ...seen, runnerDigest };
}
