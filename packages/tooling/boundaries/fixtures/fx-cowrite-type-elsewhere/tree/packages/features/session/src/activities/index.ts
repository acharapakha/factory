import type { Id } from "@fixture/contracts/kernel";
import { commitTurn } from "./commit-turn.ts";

export const activities = { commitTurn, id: (id: Id): Id => id };

export type { CommitTurnTx } from "../generated/commit-turn-tx.ts";
