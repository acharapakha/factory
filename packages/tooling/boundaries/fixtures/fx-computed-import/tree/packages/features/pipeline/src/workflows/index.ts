import { alpha } from "@fixture/domain/alpha";
import type { Id } from "@fixture/contracts/kernel";
import { step } from "./step.ts";

export const workflow = (id: Id): Id => step(alpha(id));

const name = ["@fixture", "platform-db"].join("/");
export const load = (): Promise<unknown> => import(name);
