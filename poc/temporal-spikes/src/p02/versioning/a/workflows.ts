// Build A of the P02-T01 workflows.
import { build } from "../defs.ts";

const w = build("A");
export const item = w.item;
export const humanStep = w.humanStep;
export const parent = w.parent;
export const hostCall = w.hostCall;
