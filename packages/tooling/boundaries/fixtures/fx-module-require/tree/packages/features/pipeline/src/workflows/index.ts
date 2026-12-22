import { alpha } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

declare const module: { require(id: string): unknown };
export const db = module.require("@fixture/platform-db");
