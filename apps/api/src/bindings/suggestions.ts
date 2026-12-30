import {
  type ClientPrincipal,
  type ItemId,
  validateAnswerSuggestion,
  validateItemId,
  validateSuggestionWorkList,
} from "@acharapakha/factory-contracts";
import { SUGGESTION_OWN_COMMITS_HEADER } from "@acharapakha/factory-contracts/words";
import { type RetroOwn, readSuggestionWork, retroSuggestions } from "@acharapakha/factory-features/session/api";
import { addOwn, ownSnapshot, ownSuggestionFile } from "@acharapakha/factory-platform/own";
import { answerSuggestion, type ProjectContext, readTogether, replayCommand } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, type Handler, JsonWithHeaders, OperationProblem } from "./http.ts";
import { verifiedResult } from "./result.ts";

type Git = Parameters<typeof addOwn>[2];

export interface SuggestionOwn {
  readonly root: string;
  readonly ownsInstance: (who: ClientPrincipal) => Promise<boolean>;
  readonly git?: Git;
  readonly now?: () => number;
}

const INSTRUCTION_REFUSAL =
  "Own instruction must be one of all, lead, validator, researcher, implement, review, investigate.";

function ownProblem(error: unknown): never {
  if (!(error instanceof Error)) throw error;
  const code = error.message === "Try again." ? "POLICY_STORE_UNAVAILABLE" : "invalid_request";
  const reason =
    error.message.length <= 200
      ? error.message
      : error.message.startsWith('Own instruction "')
        ? INSTRUCTION_REFUSAL
        : error.message.endsWith("has other files besides SKILL.md.")
          ? "Own skill has other files besides SKILL.md."
          : "The own entry was refused.";
  throw new OperationProblem(code, reason);
}

export async function readSuggestions(
  context: ProjectContext,
  id: ItemId | null,
  files: Pick<ArtifactStore, "get"> | undefined,
  cleanResult: Parameters<Handler>[5],
) {
  const suggestions: { entry: ReturnType<typeof retroSuggestions>[number]; answeredAt?: number }[] = [];
  if (!files || !cleanResult) return suggestions;
  const reports = await readTogether(context, (read) => read.retroReports(id));
  for (const { itemId, stored, answers } of reports) {
    const file = await files.get(context.projectId, stored.resultDigest);
    const report = await verifiedResult(file, context.projectId, itemId, stored, cleanResult);
    if (report?.kind !== "report") continue;
    const parsed = retroSuggestions(report, stored, answers);
    if (
      !parsed.length ||
      !validateSuggestionWorkList({ projectId: context.projectId, suggestions: parsed }) ||
      !(await cleanResult(parsed))
    )
      continue;
    for (const [index, entry] of parsed.entries()) {
      const answer = answers.find(({ number }) => number === index + 1);
      suggestions.push({ entry, ...(answer && { answeredAt: answer.answeredAt }) });
    }
  }
  return suggestions;
}

type ReadEntry = Awaited<ReturnType<typeof readSuggestions>>[number];

function matchOwn(snapshot: Awaited<ReturnType<typeof ownSnapshot>>, suggestions: readonly ReadEntry[]) {
  const times = new Map<string, number>();
  const commits = suggestions.map(({ entry }) => {
    const proposed = entry.state === "accepted" ? entry.suggestion.own : undefined;
    if (!proposed) return "";
    const suffix = ` (${entry.id})`;
    const matched = snapshot.commits.findLast(({ why }) => why.endsWith(suffix));
    if (matched) {
      const at = Date.parse(matched.time);
      if (Number.isFinite(at)) times.set(entry.id, at);
      return matched.commit;
    }
    const { digest } = ownSuggestionFile(proposed);
    const current = snapshot.entries.find(
      ({ kind, name, digest: stored }) => kind === proposed.kind && name === proposed.name && stored === digest,
    );
    if (current) {
      const at = Date.parse(current.time);
      if (Number.isFinite(at)) times.set(entry.id, at);
      return current.commit;
    }
    return "";
  });
  return { times, commits };
}

async function matchedOwn(own: SuggestionOwn | undefined, caller: ClientPrincipal, suggestions: readonly ReadEntry[]) {
  if (
    !own ||
    !suggestions.some(({ entry }) => entry.state === "accepted" && entry.suggestion.own) ||
    !(await own.ownsInstance(caller))
  )
    return undefined;
  const snapshot = await ownSnapshot(own.root, own.git).catch(() => {
    throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
  });
  return matchOwn(snapshot, suggestions);
}

export async function readRetroOwn(
  root: string,
  suggestions: readonly ReadEntry[],
  cleanResult: NonNullable<Parameters<Handler>[5]>,
  git?: Git,
): Promise<RetroOwn & { readonly times: ReadonlyMap<string, number> }> {
  const snapshot = await ownSnapshot(root, git);
  const { times } = matchOwn(snapshot, suggestions);
  const instructions = [];
  for (const instruction of snapshot.instructions) {
    if (await cleanResult(instruction)) instructions.push(instruction);
  }
  const entries: RetroOwn["entries"][number][] = [];
  for (const entry of snapshot.entries) {
    if (entry.kind === "instruction") continue;
    const item = { kind: entry.kind, name: entry.name };
    if (await cleanResult(item)) entries.push(item);
  }
  return { instructions, entries, times };
}

export function suggestionBindings(
  db: Repositories,
  files: Pick<ArtifactStore, "get"> | undefined,
  servingBuild = "api",
  own?: SuggestionOwn,
): readonly Binding[] {
  return [
    [
      "ListSuggestions",
      async (caller, _input, { projectId }, _stepUp, _check, cleanResult) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context) return undefined;
        const suggestions = await readSuggestions(context, null, files, cleanResult);
        const matched = await matchedOwn(own, caller, suggestions);
        return {
          projectId: context.projectId,
          suggestions: suggestions.map(({ entry }) =>
            matched?.times.has(entry.id) ? { ...entry, state: "done" as const } : entry,
          ),
        };
      },
    ],
    [
      "ListSuggestionWork",
      async (caller, _input, { projectId }, _stepUp, _check, cleanResult) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context) return undefined;
        const suggestions = await readSuggestions(context, null, files, cleanResult);
        const matched = await matchedOwn(own, caller, suggestions);
        const body = {
          projectId: context.projectId,
          suggestions: await readSuggestionWork(
            context,
            suggestions.map(({ entry }) => entry),
            (own?.now ?? Date.now)(),
            matched?.times,
          ),
        };
        return matched?.commits.some(Boolean)
          ? new JsonWithHeaders(body, { [SUGGESTION_OWN_COMMITS_HEADER]: matched.commits.join(",") })
          : body;
      },
    ],
    [
      "AnswerSuggestion",
      async (caller, input, { projectId, id }, _stepUp, check, cleanResult, checkLogin) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context || !validateItemId(id)) return undefined;
        await check?.();
        const command = readCommand(input);
        const { payload, expectedRevision } = command;
        if (!validateAnswerSuggestion(payload) || expectedRevision !== undefined)
          throw new OperationProblem("invalid_request");
        const request = commandRequest("AnswerSuggestion", id, command, { ...payload }, servingBuild);
        const earlier = await storeCommand(replayCommand(context, request).then((receipt) => receipt ?? null));
        if (earlier) return earlier;
        const suggestions = await readSuggestions(context, id, files, cleanResult);
        const matching = suggestions.filter(({ entry }) => entry.resultDigest === payload.resultDigest);
        const selected = payload.choice === "accept" ? matching[payload.number - 1] : undefined;
        if (selected && selected.answeredAt === undefined && selected.entry.suggestion.own) {
          if (!own) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
          if (!(await own.ownsInstance(caller))) return undefined;
          await checkLogin?.();
          const { title, own: proposed } = selected.entry.suggestion;
          const { path, bytes } = ownSuggestionFile(proposed);
          await addOwn(
            own.root,
            {
              kind: proposed.kind,
              name: proposed.name,
              files: [{ path, bytes }],
              why: `${title.trim()} (${selected.entry.id})`,
              singleFile: true,
            },
            own.git,
          ).catch(ownProblem);
        }
        return storeCommand(answerSuggestion(context, request, matching.length));
      },
    ],
  ];
}
