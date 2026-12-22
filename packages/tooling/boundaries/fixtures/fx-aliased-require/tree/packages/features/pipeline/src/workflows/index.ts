import { alpha } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

declare const require: (id: string) => unknown;
const load = require;
export const db = load("@fixture/platform-db");
