import { readFileSync } from "node:fs";

export type Read = typeof readFileSync;
export const read = readFileSync;
