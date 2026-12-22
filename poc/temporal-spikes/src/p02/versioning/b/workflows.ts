// Build B of the P02-T01 workflows.
import { build } from "../defs.ts";

const w = build("B");
export const item = w.item;
export const humanStep = w.humanStep;
export const parent = w.parent;
export const hostCall = w.hostCall;
