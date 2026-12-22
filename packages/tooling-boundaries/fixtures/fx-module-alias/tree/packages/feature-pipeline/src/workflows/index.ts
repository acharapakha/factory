import { alpha } from "@fixture/domain-alpha";
import type { Id } from "@fixture/kernel";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

const loader = module;
export const db = loader.require("@fixture/platform-db");
