import { implementActivity, registerActivities } from "@acharapakha/factory-contracts";
import { logicalTurnTransition, runFenceTransition } from "@acharapakha/factory-domain/runs";
import * as db from "@acharapakha/factory-platform-db";
import { commitTurn, prepareCommit } from "./checkpoint.ts";
import { bindRunToken, type ControlOptions, recordTransition, reserveTurn } from "./control.ts";

export type { ControlOptions } from "./control.ts";
export type { JournalFiles } from "./journal.ts";
export type { Interruption } from "./transitions.ts";

/** Every control activity of the session, bound to one project. */
export function sessionActivities(options: ControlOptions) {
  const { context } = options;
  return registerActivities([
    implementActivity("session.fenceAttempt.v1", (input) => db.fenceAttempt(context, input, { runFenceTransition })),
    implementActivity("session.reserveTurn.v1", (input) => reserveTurn(options, input)),
    implementActivity("session.abandonTurn.v1", (input) => db.abandonTurn(context, input, { logicalTurnTransition })),
    implementActivity("session.bindRunToken.v1", (input) => bindRunToken(options, input)),
    implementActivity("session.recordTransition.v1", (input) => recordTransition(options, input)),
    implementActivity("session.readTurn.v1", (input) => db.readTurn(context, input)),
    implementActivity("session.prepareCommit.v1", (input) => prepareCommit(options, input)),
    implementActivity("session.commitTurn.v1", (input) => commitTurn(options, input)),
  ]);
}
