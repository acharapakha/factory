// P02-T02 build "b-child".
import { build } from "./defs.ts";

const w = build({ stepArg: "prepare", childArg: "hello-v2" });
export const guarded = w.guarded;
export const echo = w.echo;
