import type { CommitTurnTx } from "../generated/commit-turn-tx.ts";

export const commitTurn = (tx: CommitTurnTx): string => tx.turn;

export type { CommitTurnTx } from "../generated/commit-turn-tx.ts";
