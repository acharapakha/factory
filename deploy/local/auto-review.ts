// Only on full starts, under the start lock, before the first service.
import { existsSync, readFileSync } from "node:fs";
import { type CodexReviewer, findCodexReviewer } from "../../packages/connectors/runtime-codex/src/index.ts";
import { generatedRoles, reviewFile } from "../../packages/features/projects/src/api/index.ts";
import { type LocalProject, writePrivate } from "./factory.ts";

const reasons = {
  missing: "Codex is not installed",
  signed_out: "Codex is not signed in with a ChatGPT plan",
  no_model: "Codex has no suitable review model",
  unknown: "Codex did not give a clear answer",
};

export interface ReviewOptions {
  signal: AbortSignal;
  program: string | undefined;
  read(): Promise<readonly LocalProject[]>;
}

/** A returned project has already completed ordinary setup. Otherwise the launcher runs it with the original file. */
export function automaticReview(
  { signal, program, read }: ReviewOptions,
  say: (line: string) => void,
  open: (id: string) => Promise<boolean>,
  setup: (project: LocalProject) => Promise<boolean>,
) {
  let reviewer: CodexReviewer | { state: "missing" } | undefined;
  return async (p: LocalProject) => {
    const { projectId, file, label } = p;
    if (!["ticket_without_validation", "ticket_with_review"].includes(p.project.workType)) return;
    p.checkFile();
    const before = readFileSync(file);
    const yaml = reviewFile(before.toString());
    if (yaml.chosen) return;
    if (!program || !existsSync(program)) {
      if (!reviewer) say(`Codex was not added this time because ${reasons.missing}.`);
      reviewer ??= { state: "missing" };
      return;
    }
    if (await open(projectId)) {
      say(`Codex was not added to ${label} because a ticket is open. The next full start tries again.`);
      return;
    }
    if (!reviewer) {
      reviewer = await findCodexReviewer({ program, signal });
      if (reviewer.state !== "ready") say(`Codex was not added this time because ${reasons[reviewer.state]}.`);
    }
    if (reviewer.state !== "ready" || signal.aborted) return;
    const text = yaml.edit("ticket_with_review", generatedRoles(p.profileId, reviewer.model));
    p.checkFile();
    writePrivate(file, text);
    const next = await read().then(
      (projects) => projects.find((project) => project.file === file),
      () => undefined,
    );
    if (next && (await setup(next))) {
      say(
        `Codex writes and reviews in ${label} with ${reviewer.model}. To turn it off, write profiles: {} instead of the roles.`,
      );
      return next;
    }
    // Never write over a change that the owner made meanwhile.
    if (readFileSync(file, "utf8") !== text) throw new Error(`${file} changed during setup. Start the factory again.`);
    writePrivate(file, before);
    say(`Setup with Codex failed for ${label}. Restored the original project file.`);
  };
}
