// Only full starts, under the start lock, between migration and the first service.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type CodexReviewer, findCodexReviewer } from "../../packages/connectors/runtime-codex/src/index.ts";
import { digest, digestBytes } from "../../packages/contracts/src/digest.ts";
import { reviewFile } from "../../packages/features/projects/src/api/index.ts";
import { parseAccountEmails, validAddress } from "../../packages/features/session/src/activities/host/accounts.ts";
import { digestAt } from "./addition-effects.ts";
import { fileProblem, folderProblem, type LocalProject, writePrivate } from "./factory.ts";
import type { Draft } from "./projects.ts";

type Reviewer = CodexReviewer | { state: "missing" };
const reasons = {
  missing: "Codex is not installed",
  signed_out: "Codex is not signed in with a ChatGPT plan",
  limit_reached: "Codex has reached its plan limit",
  user_rules: "Codex has personal instructions that would apply to the review",
  no_model: "Codex has no suitable review model",
  unknown: "Codex did not give a clear answer",
};

interface RecordOfReview {
  version: 1;
  projectId: string;
  state: "applying" | "applied" | "withdrawn";
  previousWorkType: string;
  leadProfileId: string;
  profileId: string;
  model: string;
  effort: "medium";
  time: string;
}

const definition = (model: string, effort: string) => ({ provider: "codex", model, effort, modelClass: "review" });
const nameOf = (model: string, effort: string) => `codex-review-${digest(definition(model, effort)).slice(7, 15)}`;
const workTypes = ["ticket_without_validation", "ticket_with_review"];

function recorded(path: string, id: string): RecordOfReview | undefined {
  if (!existsSync(path)) return;
  if (fileProblem(path)) throw new Error();
  const { version, projectId, state, previousWorkType, leadProfileId, profileId, model, effort, time } = JSON.parse(
    readFileSync(path, "utf8"),
  );
  if (
    version !== 1 ||
    projectId !== id ||
    !workTypes.includes(previousWorkType) ||
    typeof leadProfileId !== "string" ||
    !["applying", "applied", "withdrawn"].includes(state) ||
    typeof model !== "string" ||
    effort !== "medium" ||
    nameOf(model, effort) !== profileId
  )
    throw new Error();
  return { version, projectId, state, previousWorkType, leadProfileId, profileId, model, effort, time };
}

function choices({ leadProfileId, profileId, model, effort }: RecordOfReview) {
  return {
    profiles: { [profileId]: definition(model, effort) },
    bindings: { lead: { chain: [leadProfileId] }, validator: { chain: [profileId], distinct_provider_from: "lead" } },
  };
}

export function reviewAccounts(text: string, address?: string) {
  if (!parseAccountEmails(text).ok || (address !== undefined && !validAddress(address))) throw new Error();
  const lines = text.trimEnd().split("\n");
  if (lines[0] && !lines[0].includes(":")) lines[0] = `claude: ${lines[0]}`;
  const codex = lines.findIndex((line) => line.startsWith("codex: "));
  const fallback = address === undefined && codex < 0;
  if (codex < 0) lines.push(`codex: ${address ?? lines.find((line) => line.startsWith("claude: "))?.slice(8)}`);
  else if (address) lines[codex] = `codex: ${address}`;
  const next = lines.join("\n") + (text.endsWith("\n") ? "\n" : "");
  if (!parseAccountEmails(next, ["claude", "codex"]).ok) throw new Error();
  return { next, fallback };
}

export interface ReviewOptions {
  signal: AbortSignal;
  accountFile: string;
  program: string | undefined;
  read(draft?: Draft): Promise<readonly LocalProject[]>;
}

/** A successful attempt replaces ordinary setup. Otherwise the caller sets up the original project. */
export function automaticReview(
  home: string,
  { signal, accountFile, program, read }: ReviewOptions,
  say: (line: string) => void,
  open: (id: string) => Promise<boolean>,
  setup: (project: LocalProject, account: string) => Promise<boolean>,
) {
  const folder = join(home, "automatic-review");
  const draft = join(folder, "project.draft.yaml");
  const accounts = join(folder, "account.draft");
  const clean = () => {
    for (const file of [draft, accounts]) {
      try {
        rmSync(file, { force: true });
      } catch {
        say("A private Codex review draft could not be removed. The next start will try again.");
      }
    }
  };
  try {
    if (existsSync(folder) && !folderProblem(folder)) {
      clean();
      for (const name of readdirSync(folder))
        if (/^(project\.draft\.yaml|account\.draft|[a-f0-9-]{36}\.(json|yaml))\.[a-f0-9]{16}\.new$/.test(name))
          rmSync(join(folder, name));
    }
  } catch {
    say("The factory could not check old Codex review drafts. It will keep the current settings.");
    return async () => undefined;
  }
  let answer: Reviewer | undefined;
  let explained = false;

  return async (p: LocalProject): Promise<LocalProject | undefined> => {
    const { projectId, file, label } = p;
    const path = join(folder, `${projectId}.json`);
    const copy = join(folder, `${projectId}.yaml`);
    const wait = () => say(`Codex review for ${label} will wait for the first start after the open ticket ends.`);
    const save = (record: RecordOfReview, state: RecordOfReview["state"]) =>
      writePrivate(path, JSON.stringify({ ...record, state, time: new Date().toISOString() }));
    const current = async (draft?: Draft) => {
      const project = (await read(draft)).find(
        (candidate) => candidate.projectId === projectId && candidate.file === file,
      );
      if (!project) throw new Error();
      return project;
    };
    try {
      if (!workTypes.includes(p.project.workType)) return;
      if (existsSync(folder) && folderProblem(folder)) throw new Error();
      p.checkFile();
      const before = readFileSync(file);
      const yaml = reviewFile(before.toString());
      const prior = recorded(path, projectId);
      if (yaml.chosen) {
        if (!prior || prior.leadProfileId !== p.profileId) return;
        const { profiles, bindings } = choices(prior);
        if (!yaml.matches(profiles, bindings)) return;
      } else if (prior?.state === "applied") {
        say(`You turned off Codex review for ${label}. It will stay off.`);
        return;
      }

      answer ??= program && existsSync(program) ? await findCodexReviewer({ program, signal }) : { state: "missing" };
      signal.throwIfAborted();
      if (!yaml.chosen && answer.state !== "ready") {
        if (!explained) say(`${reasons[answer.state]}. No automatic reviewer was added.`);
        explained = true;
        return;
      }
      if (await open(projectId)) {
        wait();
        return;
      }
      signal.throwIfAborted();
      let record: RecordOfReview;
      let reason = "project setup failed with Codex";
      let account: ReturnType<typeof reviewAccounts> | undefined;
      if (fileProblem(accountFile)) throw new Error();
      const original = readFileSync(accountFile);
      if (yaml.chosen && prior) {
        record = prior;
        if (answer.state === "ready" || answer.state === "unknown") {
          if (await setup(p, accountFile)) {
            if (prior.state === "applying") save(prior, "applied");
            return p;
          }
          signal.throwIfAborted();
          if (await open(projectId)) {
            wait();
            return;
          }
        } else reason = reasons[answer.state];
      } else {
        if (answer.state !== "ready") return;
        const { model, effort } = answer;
        record = {
          version: 1,
          projectId,
          state: "applying",
          previousWorkType: p.project.workType,
          leadProfileId: p.profileId,
          model,
          effort,
          profileId: nameOf(model, effort),
          time: new Date().toISOString(),
        };
        account = reviewAccounts(original.toString("latin1"), answer.address);
      }
      signal.throwIfAborted();
      const text = account ? yaml.edit("ticket_with_review", choices(record)) : yaml.edit(record.previousWorkType);
      if (!existsSync(folder)) mkdirSync(folder, { mode: 0o700 });
      if (folderProblem(folder)) throw new Error();
      try {
        writePrivate(draft, text);
        if (account) writePrivate(accounts, account.next);
        const proposed = await current({ file: draft, replaces: file });
        signal.throwIfAborted();
        p.checkFile();
        if (!(await setup({ ...proposed, file: draft }, account ? accounts : accountFile))) {
          signal.throwIfAborted();
          if (await open(projectId)) wait();
          else
            say(
              `Codex review could not be changed for ${label} because project setup failed. Keeping the current file.`,
            );
          return;
        }
        signal.throwIfAborted();
        proposed.checkFile();
        const unchanged = () => {
          if (digestAt(file) !== digestBytes(before) || digestAt(accountFile) !== digestBytes(original))
            throw new Error();
        };
        unchanged();
        if (account) {
          const expected = digestBytes(Buffer.from(account.next));
          if (fileProblem(accounts) || digestAt(accounts) !== expected) throw new Error();
          if (!existsSync(copy)) writePrivate(copy, before);
          save(record, "applying");
          unchanged();
          renameSync(accounts, accountFile);
          if (digestAt(accountFile) !== expected) throw new Error();
        }
        p.checkFile();
        renameSync(draft, file);
        // The new file is live. A failed record write must never send the old file to setup.
        try {
          save(record, account ? "applied" : "withdrawn");
        } catch {
          say(`The factory could not record the change to Codex review for ${label}.`);
        }
        if (account) {
          if (account.fallback) say("Codex gave no address. The factory uses the protected Claude address.");
          say(
            `Codex reviews ${label} with ${record.model}. To turn it off, remove profiles and both roles from the project file and set workType: ticket_without_validation.`,
          );
        } else say(`Codex review was removed from ${label} because ${reason}.`);
        const placed = await current();
        if (digestAt(file) !== digestBytes(Buffer.from(text))) throw new Error();
        return placed;
      } finally {
        clean();
      }
    } catch {
      if (!signal.aborted) say(`Codex review for ${label} could not be updated safely. Using the project file.`);
      return;
    }
  };
}
