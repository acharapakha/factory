import {
  type ItemId,
  validateAnswerSuggestion,
  validateItemId,
  validateSuggestionWorkList,
} from "@acharapakha/factory-contracts";
import { readSuggestionWork, retroSuggestions } from "@acharapakha/factory-features/session/api";
import { answerSuggestion, type ProjectContext, readTogether, replayCommand } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, type Handler, OperationProblem } from "./http.ts";
import { verifiedResult } from "./result.ts";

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

export function suggestionBindings(
  db: Repositories,
  files: Pick<ArtifactStore, "get"> | undefined,
  servingBuild = "api",
): readonly Binding[] {
  return [
    [
      "ListSuggestions",
      async (caller, _input, { projectId }, _stepUp, _check, cleanResult) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context) return undefined;
        const suggestions = await readSuggestions(context, null, files, cleanResult);
        return { projectId: context.projectId, suggestions: suggestions.map(({ entry }) => entry) };
      },
    ],
    [
      "ListSuggestionWork",
      async (caller, _input, { projectId }, _stepUp, _check, cleanResult) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context) return undefined;
        const suggestions = await readSuggestions(context, null, files, cleanResult);
        return {
          projectId: context.projectId,
          suggestions: await readSuggestionWork(
            context,
            suggestions.map(({ entry }) => entry),
            Date.now(),
          ),
        };
      },
    ],
    [
      "AnswerSuggestion",
      async (caller, input, { projectId, id }, _stepUp, check, cleanResult) => {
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
        return storeCommand(
          answerSuggestion(
            context,
            request,
            suggestions.filter(({ entry }) => entry.resultDigest === payload.resultDigest).length,
          ),
        );
      },
    ],
  ];
}
