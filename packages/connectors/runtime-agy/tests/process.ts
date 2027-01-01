import { lstatSync } from "node:fs";
import { dirname, sep } from "node:path";
import { PassThrough } from "node:stream";
import type { AgyHost } from "@acharapakha/factory-connectors/runtime-agy";
import { readLines } from "@acharapakha/factory-platform/host-program";
import type { Control, Launch } from "./fake.ts";
import { execute } from "./fake-agy.ts";

let nextPid = 1;
const running = new Set<number>();
export const alive = (pid: number) => running.has(pid);

export function memoryHost(
  home: string,
  control: Control,
  file: string,
  record: (launch: Launch) => void,
  beforePluginList: () => Promise<void>,
): AgyHost {
  const launch: AgyHost["launch"] = async ({ args, env, cwd, input }) => {
    const pid = nextPid++;
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let complaint = "";
    stderr.setEncoding("utf8").on("data", (part: string) => {
      complaint += part;
    });
    const stopped = Promise.withResolvers<void>();
    const started = { pid, args, env, cwd };
    running.add(pid);
    record(started);
    const ended = execute(
      structuredClone(control),
      started,
      file,
      stdin,
      stdout,
      stderr,
      stopped.promise,
      beforePluginList,
    ).finally(() => {
      running.delete(pid);
      stdin.end();
      stdout.end();
      stderr.end();
    });
    ended.catch(() => {});
    if (input !== null) stdin.end(input);
    return {
      output: stdout,
      send: (text) => {
        if (text === null) stdin.end();
        else stdin.write(text);
      },
      complaint: async () => complaint,
      ended,
      requestPause: () => {
        if (!alive(pid)) return false;
        stopped.resolve();
        return true;
      },
      stop: async () => {
        stopped.resolve();
        await ended;
      },
    };
  };

  const collect = async (
    command: Parameters<AgyHost["runToEnd"]>[0],
    signal: AbortSignal | undefined,
    read: (output: AsyncIterable<Uint8Array>) => Promise<void>,
  ) => {
    signal?.throwIfAborted();
    const child = await launch(command);
    const abort = () => void child.stop().catch(() => {});
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    try {
      await read(child.output);
      return await child.ended;
    } finally {
      signal?.removeEventListener("abort", abort);
      await child.stop();
    }
  };

  const runBounded: AgyHost["runBounded"] = async (command, _timeout, limit, signal) => {
    let output = "";
    let bytes = 0;
    const code = await collect(command, signal, async (stream) => {
      const chunks: Uint8Array[] = [];
      for await (const part of stream) {
        bytes += part.length;
        if (bytes <= limit) chunks.push(part);
      }
      output = Buffer.concat(chunks).toString();
    });
    if (signal?.aborted) return { code: null, stdout: "", stopped: "aborted" };
    if (bytes > limit) return { code: null, stdout: "", stopped: "output_limit" };
    return { code, stdout: output };
  };

  return {
    home,
    canRun: async () => true,
    // Only the test's own folders are read. Everything above them counts as empty.
    pathMissing: async (path) => !path.startsWith(dirname(home) + sep) || !lstatSync(path, { throwIfNoEntry: false }),
    env: { FACTORY_TEST_PARENT: "secret" },
    launch,
    runBounded,
    runBriefly: async (command, timeout, signal) => {
      const result = await runBounded(command, timeout, 16 * 1024 * 1024, signal);
      return result.code === 0 ? result.stdout : undefined;
    },
    runToEnd: async (command, signal, known) => {
      const code = await collect(command, signal, async (stream) => {
        for await (const line of readLines(stream)) known(line);
      });
      signal.throwIfAborted();
      return code === 0;
    },
  };
}
