import { alpha } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

const key = ["get", "Builtin", "Module"].join("") as "getBuiltinModule";
export const loader = process[key]("module");
