// Probe (b) fixture for the workflow zone: Date and Math.random allowed; the rest flagged.
import type { PoolConfig } from "pg";
import pg from "pg";
import { Context } from "@temporalio/activity";
import { sleep } from "@temporalio/workflow";
export const now = Date.now();
export const rnd = Math.random();
export const env = process.env.HOME;
export const f = fetch("x");
setTimeout(() => {}, 1);
console.log(pg, Context, sleep);
export const c = (x: PoolConfig): PoolConfig => x;
