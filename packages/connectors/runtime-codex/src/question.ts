import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isLeftBehind, programEnvironment, removeFolder, runBounded } from "@acharapakha/factory-platform/host-program";
import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";
import { readFrames } from "./frames.ts";
import type { CodexHost } from "./index.ts";
import { fastModel } from "./models.ts";
import { closeCatalogue, reviewerProgram } from "./program.ts";
import { questionArguments } from "./settings.ts";

const OUTPUT_BYTES = 64 * 1024;

export const askCodex = async (
  program: string,
  { rules, text }: Parameters<NonNullable<ProviderConnector["ask"]>>[1],
  timeoutMs: number,
  stop: AbortSignal,
  host: CodexHost,
) => {
  const signal = AbortSignal.any([stop, AbortSignal.timeout(timeoutMs)]);
  try {
    const { path, list } = await reviewerProgram(program, timeoutMs, signal, host.run);
    const profile = fastModel(list);
    if (!profile) return undefined;
    const { catalogue, base } = closeCatalogue(list, profile.model, profile.effort);
    const root = await mkdtemp(join(tmpdir(), "codex-question-"));
    try {
      const files = { catalogue: join(root, "models.json"), instructions: join(root, "instructions.md") };
      const own = { mode: 0o600, flag: "wx" };
      await writeFile(files.catalogue, catalogue, own);
      await writeFile(files.instructions, `${base}\n\n${rules}`, own);
      const args = questionArguments(profile, files);
      const env = programEnvironment(process.env, root);
      const end = await (host.answer ?? runBounded)(
        { path, args, env, cwd: root, input: text },
        timeoutMs,
        OUTPUT_BYTES,
        signal,
      );
      if (end.code !== 0) return undefined;
      const frames = end.stdout.trimEnd().split("\n").flatMap(readFrames);
      if (frames.at(-1)?.kind !== "completed") return undefined;
      if (frames.some(({ kind }) => kind === "call" || kind === "answer" || kind === "failed")) return undefined;
      return frames.findLast((frame) => frame.kind === "text")?.text;
    } finally {
      await removeFolder({ root });
    }
  } catch (error) {
    if (isLeftBehind(error)) throw error;
    return undefined;
  }
};
