import type { Id } from "@fixture/contracts/kernel";
import { load } from "../../../scripts/load.ts";

export const hostActivities = { id: (id: Id): Id => id };

export const pool = load;
