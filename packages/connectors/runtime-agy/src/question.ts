import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isLeftBehind, removeFolder, runBounded } from "@acharapakha/factory-platform/host-program";
import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";
import { readFrames } from "./frames.ts";
import type { AgyHost } from "./host.ts";
import { checkedModels } from "./models.ts";
import { checkAbove, userHome } from "./program.ts";
import { programInput, programSwitches, questionArguments, writeQuestionAgent } from "./settings.ts";

const OUTPUT_BYTES = 64 * 1024;

export const askAgy =
  (host?: AgyHost): NonNullable<ProviderConnector["ask"]> =>
  async (path, { rules, text }, timeoutMs, stop) => {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(timeoutMs)]);
    try {
      const profile = (await checkedModels(path, timeoutMs, signal, host)).find(({ tier }) => tier === "fast");
      if (!profile) return undefined;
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
        if (end.code !== 0) return undefined;
        const frames = end.stdout.trimEnd().split("\n").flatMap(readFrames);
        const final = frames.at(-1);
        return final?.kind === "completed" ? final.response : undefined;
      } finally {
        await removeFolder({ root });
      }
    } catch (error) {
      if (isLeftBehind(error)) throw error;
      return undefined;
    }
  };
