import { alpha } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";
import { Pool } from "./node_modules_helper.ts";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

export const pool = Pool;
