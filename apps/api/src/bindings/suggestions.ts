import { type ItemId, validateAnswerSuggestion, validateItemId } from "@acharapakha/factory-contracts";
import { retroSuggestions } from "@acharapakha/factory-features/session/api";
import { answerSuggestion, type ProjectContext, readTogether, replayCommand } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, type Handler, OperationProblem } from "./http.ts";
import { verifiedResult } from "./result.ts";

export function suggestionBindings(
  db: Repositories,
  files: Pick<ArtifactStore, "get"> | undefined,
  servingBuild = "api",
): readonly Binding[] {
  async function read(context: ProjectContext, id: ItemId | null, cleanResult: Parameters<Handler>[5]) {
    const reports = await readTogether(context, (read) => read.retroReports(id));
    const suggestions: ReturnType<typeof retroSuggestions> = [];
    for (const { itemId, stored, answers } of reports) {
      const file = await files?.get(context.projectId, stored.resultDigest);
      const report = await verifiedResult(file, context.projectId, itemId, stored, cleanResult);
      if (report?.kind !== "report") continue;
      const parsed = retroSuggestions(report, stored, answers);
      if (parsed.length && (await cleanResult?.(parsed))) suggestions.push(...parsed);
    }
    return suggestions;
  }

  return [
    [
      "ListSuggestions",
      async (caller, _input, { projectId }, _stepUp, _check, cleanResult) => {
        const context = await openForOwner(db, caller, projectId);
        if (!context) return undefined;
        return { projectId: context.projectId, suggestions: await read(context, null, cleanResult) };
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
        const suggestions = await read(context, id, cleanResult);
        return storeCommand(
          answerSuggestion(
            context,
            request,
            suggestions.filter((entry) => entry.resultDigest === payload.resultDigest).length,
          ),
        );
      },
    ],
  ];
}
