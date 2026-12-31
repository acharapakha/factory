import { implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { logicalTurnTransition, runFenceTransition } from "@acharapakha/factory-domain/runs";
import type { ModelPrice } from "@acharapakha/factory-domain/usage";
import * as db from "@acharapakha/factory-platform-db";
import { commitTurn, prepareCommit } from "./checkpoint.ts";
import { bindRunToken, type ControlOptions, recordTransition, reserveTurn } from "./control.ts";
import { final } from "./failures.ts";
import { meterTurn } from "./meter.ts";

export { type AssemblyHost, recordAssembly, reviewRules, rulesWithRoundHistory } from "./assembly.ts";
export type { ControlOptions } from "./control.ts";
export type { JournalFiles } from "./journal.ts";
export { isPlanTitle, PLAN_RULES } from "./plan-rules.ts";
export { previousCheckFailure, sensitiveChange } from "./previous-check.ts";
export type { Interruption } from "./transitions.ts";

/** Every control activity of the session, bound to one project. */
export function sessionActivities(options: ControlOptions & { readonly modelPrices: readonly ModelPrice[] }) {
  const { context, modelPrices } = options;
  return registerActivities([
    implementActivity("session.fenceAttempt.v1", (input) =>
      final(db.fenceAttempt(context, input, { runFenceTransition })),
    ),
    implementActivity("session.meterTurn.v1", (input) => final(meterTurn(context, input, modelPrices))),
    implementActivity("session.reserveTurn.v1", (input) => final(reserveTurn(options, input))),
    implementActivity("session.abandonTurn.v1", (input) =>
      final(db.abandonTurn(context, input, { logicalTurnTransition })),
    ),
    implementActivity("session.bindRunToken.v1", (input) => final(bindRunToken(options, input))),
    implementActivity("session.recordTransition.v1", (input) => final(recordTransition(options, input))),
    implementActivity("session.readTurn.v1", (input) => final(db.readTurn(context, input))),
    implementActivity("session.prepareCommit.v1", (input) => final(prepareCommit(options, input))),
    implementActivity("session.commitTurn.v1", (input) => final(commitTurn(options, input))),
  ]);
}
