// Only full starts, under the start lock, between migration and the first service.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type CodexReviewer, findCodexReviewer } from "../../packages/connectors/runtime-codex/src/index.ts";
import { digestBytes } from "../../packages/contracts/src/digest.ts";
import {
  generatedModel,
  generatedReviewer,
  generatedRoles,
  generatedWriter,
  reviewFile,
  servedTools,
} from "../../packages/features/projects/src/api/index.ts";
import { parseAccountEmails, validAddress } from "../../packages/features/session/src/activities/host/accounts.ts";
import { WORKSPACE_TOOL_NAMES } from "../../packages/features/session/src/activities/host/workspace-tools/index.ts";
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

const failures = {
  run_token_found: "the Codex check script found the run token",
  token_search_unproven: "the Codex search for the run token gave no usable answer",
  login_sent_to_stand_in: "Codex sent its login to the local stand-in",
  tool_list_missing: "the Codex model did not give its tool list",
  own_tools_on: "Codex could still reach the host or use an unexpected tool",
  timeout: "the Codex check ran out of time",
  unknown: "Codex did not pass the runner’s check",
};

function reasonFor(answer: Exclude<Reviewer, { state: "ready" }>) {
  return answer.state === "check_failed" ? failures[answer.reason] : reasons[answer.state];
}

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
  /** Whether Codex got the writer's place. False if the owner took it out again, and absent from before Codex wrote. */
  writer?: boolean;
}

const workTypes = ["ticket_without_validation", "ticket_with_review"];

function recorded(path: string, id: string): RecordOfReview | undefined {
  if (!existsSync(path)) return;
  if (fileProblem(path)) throw new Error();
  const { version, projectId, state, previousWorkType, leadProfileId, profileId, model, effort, time, writer } =
    JSON.parse(readFileSync(path, "utf8"));
  if (
    version !== 1 ||
    projectId !== id ||
    !workTypes.includes(previousWorkType) ||
    typeof leadProfileId !== "string" ||
    !["applying", "applied", "withdrawn"].includes(state) ||
    typeof model !== "string" ||
    effort !== "medium" ||
    (writer !== undefined && typeof writer !== "boolean") ||
    generatedReviewer(leadProfileId, model).profileId !== profileId
  )
    throw new Error();
  return {
    version,
    projectId,
    state,
    previousWorkType,
    leadProfileId,
    profileId,
    model,
    effort,
    time,
    ...(writer !== undefined && { writer }),
  };
}

/** Only a full setup can settle an interrupted change, including one that left the old file in place. */
export function checkReviewRecords(home: string, projects: readonly LocalProject[], phase: "resume" | "after setup") {
  const folder = join(home, "automatic-review");
  if (!existsSync(folder)) return;
  for (const { projectId, project } of projects) {
    const path = join(folder, `${projectId}.json`);
    try {
      if (folderProblem(folder)) throw new Error();
      const prior = recorded(path, projectId);
      if (prior?.state !== "applying") continue;
      if (phase === "after setup") {
        const state = generatedModel(project) === prior.model ? "applied" : "withdrawn";
        // The move to both roles may have stopped before the file was replaced. Then the next start tries it again.
        const { writer, ...rest } = prior;
        const moved = writer === true && state === "applied" && !generatedWriter(project) ? rest : prior;
        writePrivate(path, JSON.stringify({ ...moved, state, time: new Date().toISOString() }));
        continue;
      }
    } catch {
      // A full start already reported the unreadable record. Resume cannot tell how far setup got.
      if (phase === "after setup") continue;
    }
    throw new Error("A change to Codex review may be unfinished. Run pnpm factory:up.");
  }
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
  setup: (project: LocalProject, account: string, attempt: boolean) => Promise<boolean>,
  selected: readonly LocalProject[],
  archived: readonly string[],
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
    if (existsSync(folder)) {
      if (folderProblem(folder)) throw new Error();
      clean();
      for (const name of readdirSync(folder))
        if (/^(project\.draft\.yaml|account\.draft|[a-f0-9-]{36}\.(json|yaml))\.[a-f0-9]{16}\.new$/.test(name))
          rmSync(join(folder, name));
    }
  } catch {
    say("The factory could not check old Codex review drafts. It will keep the current settings.");
    return async () => undefined;
  }
  // An existing reviewer decides which model to check even if a new project comes first.
  let model: string | undefined;
  for (const p of selected) {
    const found = generatedModel(p.project);
    if (!found) continue;
    try {
      const prior = recorded(join(folder, `${p.projectId}.json`), p.projectId);
      if (prior?.model === found && prior.leadProfileId === p.profileId) {
        model = found;
        break;
      }
    } catch {
      // The project's own turn will report an unreadable record.
    }
  }
  const tools = [
    ...servedTools(selected.some((p) => p.helpers)).map((name) => `mcp__factory__${name}`),
    ...WORKSPACE_TOOL_NAMES.map((name) => `mcp__sandbox__${name}`),
  ];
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
        if (generatedModel(p.project) !== prior.model) return;
      } else if (prior?.state === "applied") {
        say(`You turned off Codex review for ${label}. It will stay off.`);
        return;
      }

      answer ??=
        program && existsSync(program)
          ? await findCodexReviewer({ program, signal, tools, ...(model && { model }) })
          : { state: "missing" };
      signal.throwIfAborted();
      if (!yaml.chosen && answer.state !== "ready") {
        if (!explained) say(`No automatic reviewer was added because ${reasonFor(answer)}.`);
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
      const unchanged = () => {
        if (digestAt(file) !== digestBytes(before) || digestAt(accountFile) !== digestBytes(original))
          throw new Error();
      };
      const replaceAccount = (next: string) => {
        const expected = digestBytes(Buffer.from(next));
        if (fileProblem(accounts) || digestAt(accounts) !== expected) throw new Error();
        unchanged();
        renameSync(accounts, accountFile);
        if (digestAt(accountFile) !== expected) throw new Error();
      };
      if (yaml.chosen && prior) {
        // An owner who took the writer out again keeps it out, also when Codex goes away and comes back.
        const both = generatedWriter(p.project);
        record = prior.writer && !both && prior.state === "applied" ? { ...prior, writer: false } : prior;
        if (answer.state === "ready" && answer.model !== prior.model) {
          reason = "Codex was checked for another model";
        } else if (
          answer.state === "ready" &&
          !both &&
          (prior.writer === undefined || (prior.writer && prior.state === "applying"))
        ) {
          // This file is from before Codex wrote changes. It gets the writer once, in the same way as a new one.
          record = { ...prior, writer: true };
          account = reviewAccounts(original.toString("latin1"), answer.address);
        } else if (answer.state === "ready" || answer.state === "unknown") {
          const next =
            answer.state === "ready" && answer.address !== undefined
              ? reviewAccounts(original.toString("latin1"), answer.address).next
              : undefined;
          const changed = next !== undefined && next !== original.toString("latin1");
          try {
            if (changed) writePrivate(accounts, next);
            if (await setup(p, changed ? accounts : accountFile, false)) {
              signal.throwIfAborted();
              if (changed) {
                replaceAccount(next);
                say("The factory updated the protected Codex account.");
              }
              return p;
            }
          } finally {
            if (changed) clean();
          }
          signal.throwIfAborted();
          if (await open(projectId)) {
            wait();
            return;
          }
        } else reason = reasonFor(answer);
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
          profileId: generatedReviewer(p.profileId, model).profileId,
          time: new Date().toISOString(),
          writer: prior?.writer !== false,
        };
        account = reviewAccounts(original.toString("latin1"), answer.address);
      }
      signal.throwIfAborted();
      const text = account
        ? yaml.edit(
            "ticket_with_review",
            (record.writer ? generatedRoles : generatedReviewer)(record.leadProfileId, record.model),
          )
        : yaml.edit(record.previousWorkType);
      if (!existsSync(folder)) mkdirSync(folder, { mode: 0o700 });
      if (folderProblem(folder)) throw new Error();
      try {
        writePrivate(draft, text);
        if (account) writePrivate(accounts, account.next);
        const proposed = await current({ file: draft, replaces: file, archived });
        signal.throwIfAborted();
        p.checkFile();
        const previous = prior && readFileSync(path);
        save(record, "applying");
        let applied = false;
        try {
          applied = await setup({ ...proposed, file: draft }, account ? accounts : accountFile, true);
        } finally {
          if (!applied && !signal.aborted) {
            if (previous) writePrivate(path, previous);
            else rmSync(path);
          }
        }
        if (!applied) {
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
        unchanged();
        if (account) {
          if (!existsSync(copy)) writePrivate(copy, before);
          replaceAccount(account.next);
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
            `${record.writer ? "Codex writes and reviews changes in" : "Codex reviews"} ${label} with ${record.model}. To turn it off, remove both roles and write profiles: {} and workType: ticket_without_validation in the project file.`,
          );
        } else say(`Codex was removed from ${label} because ${reason}.`);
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
