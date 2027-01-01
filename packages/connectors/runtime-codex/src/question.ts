import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  chatSession,
  isLeftBehind,
  programEnvironment,
  removeFolder,
  runBounded,
} from "@acharapakha/factory-platform/host-program";
import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";
import { readFrames } from "./frames.ts";
import type { CodexHost } from "./index.ts";
import { fastModel } from "./models.ts";
import { closeCatalogue, reviewerProgram } from "./program.ts";
import { ADAPTER_VERSION, questionArguments } from "./settings.ts";
import { added } from "./usage.ts";

const OUTPUT_BYTES = 64 * 1024;

export const askCodex = async (
  program: string,
  question: Parameters<NonNullable<ProviderConnector["chat"]>>[1],
  timeoutMs: number,
  stop: AbortSignal,
  host: CodexHost,
  /** Whether the program keeps the conversation for a later turn. */
  keeps = true,
): ReturnType<NonNullable<ProviderConnector["chat"]>> => {
  const signal = AbortSignal.any([stop, AbortSignal.timeout(timeoutMs)]);
  try {
    const { rules, text } = question;
    const { path, list, digest, version } = await reviewerProgram(program, timeoutMs, signal, host.run);
    const profile = fastModel(list);
    if (!profile) return undefined;
    const { catalogue, base } = closeCatalogue(list, profile.model, profile.effort);
    const root = await mkdtemp(join(tmpdir(), "codex-question-"));
    try {
      const files = { catalogue: join(root, "models.json"), instructions: join(root, "instructions.md") };
      const own = { mode: 0o600, flag: "wx" };
      await writeFile(files.catalogue, catalogue, own);
      await writeFile(files.instructions, `${base}\n\n${rules}`, own);
      if (question.model && question.model !== profile.model) return;
      const chat = keeps
        ? chatSession([digest, version, ADAPTER_VERSION, profile, catalogue, rules], question.continuation)
        : undefined;
      const args = questionArguments(profile, files, chat);
      const env = programEnvironment(process.env, root);
      const end = await (host.answer ?? runBounded)(
        { path, args, env, cwd: root, input: text },
        timeoutMs,
        OUTPUT_BYTES,
        signal,
      );
      const frames = end.stdout.trimEnd().split("\n").flatMap(readFrames);
      const final = frames.at(-1);
      if (final?.kind !== "completed" && final?.kind !== "failed") return;
      const meter = { model: profile.model, usage: added(final.usage, chat?.used ?? {}) };
      if (
        end.code !== 0 ||
        final.kind === "failed" ||
        frames.some(({ kind }) => kind === "call" || kind === "answer" || kind === "failed")
      )
        return meter;
      const id = frames.find((f) => f.kind === "session")?.id;
      const answer = frames.findLast((f) => f.kind === "text")?.text;
      if (!answer || (chat && !id)) return meter;
      return { ...meter, text: answer, ...(chat && id && { continuation: chat.save(id, final.usage) }) };
    } finally {
      await removeFolder({ root });
    }
  } catch (error) {
    if (isLeftBehind(error)) throw error;
    return undefined;
  }
};
