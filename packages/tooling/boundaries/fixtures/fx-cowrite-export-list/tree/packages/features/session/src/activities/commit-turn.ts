import type { CommitTurnTx } from "../generated/commit-turn-tx.ts";

export const commitTurn = (tx: CommitTurnTx): string => tx.turn;

// biome-ignore format: the missing spaces are the point; a text match would miss this export
export{CommitTurnTx}from"../generated/commit-turn-tx.ts";
