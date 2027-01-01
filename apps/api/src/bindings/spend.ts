import { PROVIDERS } from "@acharapakha/factory-connectors/providers";
import { type SpendRollup, validateItemId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { itemRunSpend, projectSpend } from "@acharapakha/factory-features/session/api";
import { type ProjectContext, readsAsOwner, readTogether } from "@acharapakha/factory-platform-db";
import { open, openForOwnerOrChat, type Repositories } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";

const priceLists = PROVIDERS.flatMap(({ prices }) => (prices ? [prices] : []));
const models = priceLists.flatMap(({ models }) => models);
const checkedOn = priceLists.reduce(
  // biome-ignore lint/complexity/useMathMinMax: ISO date strings compare lexically and Math.max would return NaN.
  (latest, list) => (list.checkedOn > latest ? list.checkedOn : latest),
  PROVIDERS[0].prices.checkedOn,
);

export const runPrices = { models, checkedOn };
/**
 * What an item has used. No cost is recorded, so each counted attempt is listed as one whose cost is unknown, and the
 * answer never passes for complete. `turns_without_tokens` says how many turns the tokens leave out.
 */
const spendOf = (context: ProjectContext, itemId: SpendRollup["rootItemId"]): Promise<SpendRollup | undefined> =>
  readTogether(context, async (read) => {
    if (!(await read.item(itemId)) && !(await read.intake(itemId))) return undefined;
    const { attempts, turns, uncounted, agentSeconds, position } = await read.itemUsage(itemId);
    const sum = (field: "newInputTokens" | "cachedInputTokens" | "outputTokens") =>
      attempts.reduce((total, used) => total + used[field], 0);
    const measured = { measurementQuality: "measured" } as const;
    // The program's own numbers. Nothing here can check them.
    const reported = { measurementQuality: "reported" } as const;
    const quantitiesByUnit: SpendRollup["quantitiesByUnit"] = [
      { unit: "agent_seconds", quantity: agentSeconds, ...measured },
      { unit: "turns", quantity: turns, ...measured },
      { unit: "turns_without_tokens", quantity: uncounted, ...measured },
      ...(attempts.length === 0
        ? []
        : [
            { unit: "new_input_tokens", quantity: sum("newInputTokens"), ...reported },
            { unit: "cached_input_tokens", quantity: sum("cachedInputTokens"), ...reported },
            { unit: "output_tokens", quantity: sum("outputTokens"), ...reported },
          ]),
    ];
    return {
      projectId: context.projectId,
      rootItemId: itemId,
      asOfCursor: String(position),
      scope: "own",
      includedItemIds: [itemId],
      byItem: [{ itemId, totalsByCurrency: [], quantitiesByUnit }],
      totalsByCurrency: [],
      quantitiesByUnit,
      estimatedComponents: [],
      unavailableComponents: attempts.map(({ runId, generation, turn }) => ({
        itemId,
        usageId: digest([runId, generation, turn]),
      })),
      completeness: "incomplete",
      gaps: ["unavailable_cost"],
      evidenceRefs: [],
    };
  });

/** Only the project's owner and their chats see what its work uses. A member and a stranger get the same refusal. */
export function spendBindings(db: Repositories): readonly Binding[] {
  const runHistory = (async (caller, _input, { projectId, id }) => {
    const context = await openForOwnerOrChat(db, caller, projectId);
    if (context && validateItemId(id)) return itemRunSpend(context, id, runPrices);
  }) satisfies Binding[1];
  return [
    [
      "GetProjectSpend",
      async (caller, _input, { projectId }) => {
        const context = await openForOwnerOrChat(db, caller, projectId);
        return context && projectSpend(context, { models, checkedOn });
      },
    ],
    [
      "GetItemRunSpend",
      async (caller, input, target) => {
        const report = await runHistory(caller, input, target);
        if (report) return { ...report, runs: report.runs.map(({ conversation: _conversation, ...run }) => run) };
      },
    ],
    ["GetItemRunHistory", runHistory],
    [
      "GetSpend",
      async (caller, input, { projectId, id }) => {
        const context = await open(db, caller, projectId);
        if (!context || !readsAsOwner(context) || !validateItemId(id)) return undefined;
        // No item starts another one yet. An answer for the chain would claim that this had been looked at.
        if (!input || typeof input !== "object" || !("scope" in input) || input.scope !== "own")
          throw new OperationProblem("invalid_request");
        return spendOf(context, id);
      },
    ],
  ];
}
