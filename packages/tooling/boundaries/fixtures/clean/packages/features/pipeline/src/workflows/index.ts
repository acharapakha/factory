import type { Id } from "@fixture/contracts/kernel";
import { alpha } from "@fixture/domain/alpha";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));
