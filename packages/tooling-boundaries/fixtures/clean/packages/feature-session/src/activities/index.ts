import type { Id } from "@fixture/kernel";
import { commitTurn } from "./commit-turn.ts";

export const activities = { commitTurn, id: (id: Id): Id => id };
