// Probe (b) fixture: every line below should be flagged in a domain zone.
import { readFileSync } from "node:fs";
import { sleep } from "@temporalio/workflow";
import type { PoolConfig } from "pg";
export const now = Date.now();
export const rnd = Math.random();
export const env = process.env.HOME;
export const g = globalThis.fetch;
export const f = fetch("x");
console.log(readFileSync, sleep);
export const c = (x: PoolConfig): PoolConfig => x;
