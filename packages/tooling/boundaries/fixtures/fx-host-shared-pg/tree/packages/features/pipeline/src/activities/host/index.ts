import type { Id } from "@fixture/contracts/kernel";
import { Pool } from "../../shared/pool.ts";

export const hostActivities = { id: (id: Id): Id => id };

export const pool = Pool;
