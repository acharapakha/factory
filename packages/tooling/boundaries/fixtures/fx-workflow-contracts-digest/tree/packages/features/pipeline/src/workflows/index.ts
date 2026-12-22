import { digest } from "@fixture/contracts/digest";
import { alpha } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

export const hash = digest;
