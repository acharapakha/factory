import { alpha } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

const loader = process.getBuiltinModule("module");
export const db = loader.createRequire(import.meta.url)("@fixture/platform-db");
