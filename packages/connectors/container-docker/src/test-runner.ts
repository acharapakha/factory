import { createHash } from "node:crypto";
import type {
  ContainerRuntime,
  ContainerRuntimeResult,
  ContainerScope,
  ExecHandle,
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

// No log text, stack, expected or actual value is sent back. Reject noisy runs rather than parsing their text.
const reporter = `
export default async function* (events) {
  let test, assertion, summary;
  for await (const { type, data } of events) {
    if (type === "test:stdout" || type === "test:stderr") return;
    if (type === "test:pass" || type === "test:fail") {
      if (test || data.skip || data.todo || data.nesting || data.details.type !== "test") return;
      const passed = type === "test:pass";
      const error = data.details.error;
      if (!passed && (error?.failureType !== "testCodeFailure" ||
          error.cause?.code !== "ERR_ASSERTION" || error.cause.operator !== "strictEqual")) return;
      test = { name: data.name, file: data.file, passed };
    }
    if (type === "test:diagnostic" && data.file) {
      if (assertion) return;
      assertion = JSON.parse(data.message);
    }
    if (type === "test:summary" && !data.file) summary = data;
  }
  if (!test || !assertion || summary?.counts.tests !== 1 || summary.success !== test.passed ||
      assertion.passed !== test.passed || assertion.file !== "file://" + test.file) return;
  yield JSON.stringify({ ...test, line: assertion.line, column: assertion.column });
}`;

const moduleUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const command = ["node", "--test", `--import=${moduleUrl(hook)}`, `--test-reporter=${moduleUrl(reporter)}`];

interface Options {
  readonly runtime: ContainerRuntime;
  readonly scope: Extract<ContainerScope, { kind: "sandbox" }>;
  readonly image: string;
  readonly path: string;
  readonly timeoutMs: number;
  readonly clean: (bytes: Uint8Array) => Promise<boolean>;
}

async function observe(exec: ExecHandle, abort: AbortController, { clean, path }: Options) {
  const chunks: Uint8Array[] = [];
  let length = 0;
  async function drain(stream: AsyncIterable<Uint8Array>, errors: boolean) {
    for await (const chunk of stream) {
      length += chunk.length;
      if (errors || length > 4096) abort.abort();
      else chunks.push(chunk);
    }
  }
  const [end] = await Promise.all([exec.wait(), drain(exec.stdout, false), drain(exec.stderr, true)]);
  if (abort.signal.aborted || !end.ok || end.value.oomKilledDuringExec !== false) return;
  const bytes = Buffer.concat(chunks);
  if (!bytes.length) return;
  if (!(await clean(bytes))) return "withheld";
  const result: unknown = JSON.parse(bytes.toString());
  if (!record(result)) return;
  const { name, line, column, file, passed } = result;
  if (
    file !== `/workspace/${path}` ||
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

const refused = (reason: "timeout" | "withheld" | "inconclusive" | "unavailable") =>
  ({ kind: "refused", reason }) as const;

// Even on a lost create reply, recover the full ID for cleanup. Never use a recovered run for evidence.
async function createdId<T extends { id: string }>(
  created: ContainerRuntimeResult<T>,
  reconcile: () => Promise<ContainerRuntimeResult<T | null>>,
) {
  const found = created.ok ? created : await reconcile();
  return found.ok ? found.value?.id : undefined;
}

/** The caller prepared this run's private folders. Nothing else joins its network, including the proxy. */
export async function runReproduction(options: Options) {
  const { runtime, scope, image, path, timeoutMs } = options;
  const { projectId, runId } = scope;
  const network = { kind: "sandbox-network", projectId, runId } as const;
  const net = await runtime.createNetwork({ scope: network, operationId: runId });
  const networkId = await createdId(net, () => runtime.reconcileNetwork(runId, network));
  if (!networkId) return refused("unavailable");
  await using cleanup = new AsyncDisposableStack();
  cleanup.defer(async () => {
    if (!(await runtime.removeNetwork(networkId, network)).ok) throw new Error("Network removal failed");
  });
  if (!net.ok) return refused("unavailable");
  const box = await runtime.createSandbox({
    operationId: runId,
    scope,
    networkId,
    image,
    profileClass: "sandbox-base",
    provider: "claude",
    workspace: "read_only_clone",
    env: {},
  });
  const id = await createdId(box, () => runtime.reconcileContainer(runId, scope));
  if (!id) return refused("unavailable");
  cleanup.defer(async () => {
    await runtime.stop(id, scope, { timeoutMs: 0 });
    if (!(await runtime.remove(id, scope)).ok) throw new Error("Sandbox removal failed");
  });
  if (!box.ok || !(await runtime.start(id, scope)).ok) return refused("unavailable");
  const abort = new AbortController();
  const timeout = AbortSignal.timeout(timeoutMs);
  timeout.addEventListener("abort", () => abort.abort(), { once: true });
  const exec = await runtime.exec(id, scope, {
    argv: [...command, "--", `/workspace/${path}`],
    workdir: "/workspace",
    signal: abort.signal,
    stopTimeoutMs: 0,
  });
  if (!exec.ok) return refused(timeout.aborted ? "timeout" : "unavailable");
  const seen = await observe(exec.value, abort, options);
  if (timeout.aborted) return refused("timeout");
  if (!seen) return refused("inconclusive");
  if (seen === "withheld") return refused(seen);
  const config = JSON.stringify([command, box.value.imageId, timeoutMs]);
  const runnerDigest = `sha256:${createHash("sha256").update(config).digest("hex")}`;
  return { kind: "observed" as const, ...seen, runnerDigest };
}
