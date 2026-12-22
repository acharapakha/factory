// P02-T02 build "a".
import { build } from "./defs.ts";

const w = build({ stepArg: "prepare", childArg: "hello" });
export const guarded = w.guarded;
export const echo = w.echo;
