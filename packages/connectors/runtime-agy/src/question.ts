import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chatSession, isLeftBehind, removeFolder, runBounded } from "@acharapakha/factory-platform/host-program";
import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";
import { readFrames } from "./frames.ts";
import type { AgyHost } from "./host.ts";
import { checkedModels } from "./models.ts";
import { checkAbove, filesDigest, userHome } from "./program.ts";
import { ADAPTER_VERSION, programInput, programSwitches, questionArguments, writeQuestionAgent } from "./settings.ts";

const OUTPUT_BYTES = 64 * 1024;

export const askAgy =
  (host?: AgyHost) =>
  async (
    path: string,
    { rules, text, model, continuation }: { rules: string; text: string; model?: string; continuation?: string },
    timeoutMs: number,
    stop: AbortSignal,
  ): ReturnType<NonNullable<ProviderConnector["chat"]>> => {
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
        if (model && model !== profile.model) return;
        const chat = model
          ? chatSession([await filesDigest(path, signal), ADAPTER_VERSION, profile.model, rules], continuation)
          : undefined;
        const data = chat ? join(host?.home ?? userHome(), ".gemini", "factory-chat") : join(root, "gemini");
        if (chat) await mkdir(data, { recursive: true, mode: 0o700 });
        const args = questionArguments(profile, data, chat?.id);
        const input = programInput(text);
        const end = await (host?.runBounded ?? runBounded)(
          { path, args, env, cwd, input },
          timeoutMs,
          OUTPUT_BYTES,
          signal,
        );
        const frames = end.stdout.trimEnd().split("\n").flatMap(readFrames);
        const final = frames.at(-1);
        if (final?.kind !== "completed" && final?.kind !== "failed") return;
        const meter = { model: profile.model, usage: final.usage };
        if (
          end.code !== 0 ||
          final.kind === "failed" ||
          (chat && frames.some(({ kind }) => kind === "tool" || kind === "shortened"))
        )
          return meter;
        const id = frames.find((f) => f.kind === "session")?.id;
        const answer = final.response;
        if (!answer || (chat && !id)) return meter;
        return { ...meter, text: answer, ...(chat && id && { continuation: chat.save(id) }) };
      } finally {
        await removeFolder({ root });
      }
    } catch (error) {
      if (isLeftBehind(error)) throw error;
      return undefined;
    }
  };
