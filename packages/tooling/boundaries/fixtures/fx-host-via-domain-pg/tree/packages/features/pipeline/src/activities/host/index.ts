import { Pool } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";

export const hostActivities = { id: (id: Id): Id => id };

export const pool = Pool;
