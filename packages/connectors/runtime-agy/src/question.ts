import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  HostProblem,
  isLeftBehind,
  OutputProblem,
  removeFolder,
  runBounded,
} from "@acharapakha/factory-platform/host-program";
import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";
import { readFrames } from "./frames.ts";
import type { AgyHost } from "./host.ts";
import { checkedModels } from "./models.ts";
import { checkAbove, userHome } from "./program.ts";
import { programInput, programSwitches, questionArguments, writeQuestionAgent } from "./settings.ts";

const OUTPUT_BYTES = 64 * 1024;

export const askAgy =
  (host?: AgyHost): NonNullable<ProviderConnector["ask"]> =>
  async (path, { rules, text, onFailure }, timeoutMs, stop) => {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(timeoutMs)]);
    try {
      const profile = (await checkedModels(path, timeoutMs, signal, host)).find(({ tier }) => tier === "fast");
      if (!profile) {
        onFailure?.("adapter_incompatible");
        return;
      }
      const root = await mkdtemp(join(tmpdir(), "agy-question-"));
      try {
        await checkAbove(root, host);
        const cwd = join(root, "work");
        await mkdir(cwd, { mode: 0o700 });
        await writeQuestionAgent(cwd, rules);
        const env = programSwitches({ ...(host?.env ?? process.env), HOME: host?.home ?? userHome() }, root);
        const args = questionArguments(profile, join(root, "gemini"));
        const input = programInput(text);
        const end = await (host?.runBounded ?? runBounded)(
          { path, args, env, cwd, input },
          timeoutMs,
          OUTPUT_BYTES,
          signal,
        );
        if (end.stopped) {
          onFailure?.(end.stopped);
          return;
        }
        const frames = end.stdout.trimEnd().split("\n").filter(Boolean).flatMap(readFrames);
        const final = frames.at(-1);
        if (final?.kind === "failed") {
          onFailure?.(final.cause === "login" ? "auth" : "provider_error");
          return;
        }
        if (end.code !== 0 || final?.kind !== "completed") {
          onFailure?.(end.code !== 0 ? "program_exit" : "invalid_answer");
          return;
        }
        if (!final.response.trim()) onFailure?.("no_answer");
        return final.response || undefined;
      } finally {
        await removeFolder({ root });
      }
    } catch (error) {
      if (isLeftBehind(error)) {
        onFailure?.("cleanup_failed");
        throw error;
      }
      onFailure?.(error instanceof HostProblem || error instanceof OutputProblem ? error.errorClass : "unexpected");
      return undefined;
    }
  };
