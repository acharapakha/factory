// Runs the conformance suite of one interface against the connector in a folder:
// `node check-connector.ts <kind> <folder>`. The folder's `conformance.ts` exports `open`.
// The script starts itself again with `--permission` and an empty environment, and runs the suite there.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { codeHostSharedCases } from "../src/conformance/code-host.ts";
import type { OpenCodeHost } from "../src/conformance/code-host-stand-in.ts";
import { caseFailure } from "../src/conformance/failure.ts";
import { type ConformanceProvider, providerCases } from "../src/conformance/provider.ts";
import { type OpenWorkSource, workSourceCases } from "../src/conformance/work-source.ts";
import { type OpenRuntime, workerRuntimeCases } from "../src/conformance/worker-runtime.ts";
import { isProviderConnector, type RuntimeValues } from "../src/worker-runtime/index.ts";
import { checkExport, lockOptions } from "./connector-policy.ts";

const SUITES = new Map<
  string,
  (
    open: unknown,
    reportGaps: (names: readonly string[]) => void,
  ) => readonly { name: string; run: () => Promise<void> | Promise<string | undefined> }[]
>([
  ["work-source", (open, reportGaps) => workSourceCases(open as OpenWorkSource, reportGaps)],
  ["worker-runtime", (open) => workerRuntimeCases(open as OpenRuntime<RuntimeValues>, 15_000)],
  ["code-host", (open, reportGaps) => codeHostSharedCases(open as OpenCodeHost, reportGaps)],
]);
const SCRIPT = fileURLToPath(import.meta.url);

type ConnectorModule = { connector?: unknown; open?: unknown; provider?: unknown };
interface CheckOptions {
  readonly canStart?: boolean;
  readonly writeError?: (message: string) => void;
  readonly run?: (lock: ReturnType<typeof lockOptions>) => number | null | Promise<number | null>;
  readonly load?: (file: string) => Promise<ConnectorModule>;
}

export async function checkConnector(
  [kind = "", folder = "", locked]: readonly string[],
  {
    canStart = process.permission?.has("child") !== false,
    writeError = console.error,
    run = ({ args, cwd, env }) => spawnSync(process.execPath, args, { cwd, env, stdio: "inherit" }).status,
    load = (file) => import(pathToFileURL(file).href),
  }: CheckOptions = {},
): Promise<number> {
  const fail = (message: string): number => {
    writeError(message);
    return 1;
  };

  const suite = SUITES.get(kind);
  if (suite === undefined || folder === "") {
    return fail(`Usage: check-connector.ts <kind> <folder>. The known kinds are: ${[...SUITES.keys()].join(", ")}.`);
  }

  try {
    // Only this script passes `--locked`. A caller's own `--permission` doesn't make this the locked process.
    if (locked !== "--locked") return (await run(lockOptions(folder, kind, SCRIPT, canStart))) === 0 ? 0 : 1;

    const loadModule = async (file: string) => {
      try {
        return await load(file);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Could not load ${file}: ${message.replace(/\s*[\r\n]\s*/g, " ")}`);
      }
    };
    const { connector } = await loadModule(join(folder, "index.ts"));
    checkExport(folder, connector, kind);
    if (kind === "worker-runtime" && !isProviderConnector(connector))
      return fail(`${join(folder, "index.ts")} must export a ProviderConnector as \`connector\`.`);
    const file = join(folder, "conformance.ts");
    const { open, provider } = await loadModule(file);
    if (typeof open !== "function") return fail(`${file} exports no function \`open\`.`);

    let gaps: readonly string[] = [];
    const cases = [
      ...suite(open, (names) => {
        gaps = names;
      }),
    ];
    const skipped: string[] = [];
    if (kind === "worker-runtime") {
      if (typeof provider !== "function") return fail(`${file} exports no function \`provider\`.`);
      for (const test of providerCases(provider as () => ConformanceProvider)) {
        if (test.unchecked) skipped.push(test.unchecked);
        else cases.push({ ...test, run: async () => test.run() });
      }
    }
    let status = 0;
    for (const { name, run: runCase } of cases) {
      try {
        const unchecked = await runCase();
        if (unchecked) skipped.push(unchecked);
      } catch (error) {
        status = fail(caseFailure(name, error));
      }
    }
    if (skipped.length) writeError(`Not checked: ${skipped.join(", ")}.`);
    if (gaps.length)
      writeError(`Declared ${kind === "work-source" ? "tracker" : "code host"} gaps: ${gaps.join(", ")}.`);
    return status;
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[2] === "--locked") {
    // The stand-in receives secret canaries. Only the checker's diagnostics reach the caller.
    const report = process.stderr.write.bind(process.stderr);
    const discard: typeof process.stdout.write = (
      _chunk: string | Uint8Array,
      encoding?: BufferEncoding | ((error?: Error | null) => void),
      callback?: (error?: Error | null) => void,
    ) => {
      const done = typeof encoding === "function" ? encoding : callback;
      if (done) queueMicrotask(done);
      return true;
    };
    process.stdout.write = discard;
    process.stderr.write = discard;
    process.exitCode = await checkConnector(args, { writeError: (message) => report(`${message}\n`) });
  } else {
    process.exitCode = await checkConnector(args);
  }
}
