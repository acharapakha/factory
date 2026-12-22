// T03 probe workflow: typeof for every A1 §7.1 global, as the sandbox shows them, plus Date/Math.random behaviour.
// Deliberately impure (this is the probe the C4 lint rules are about).
import { type Sinks, proxyActivities, proxySinks, sleep } from "@temporalio/workflow";
import type * as acts from "./activities.ts";

export interface ProbeSinks extends Sinks {
  probe: { record(label: string, json: string): void };
}
const { probe } = proxySinks<ProbeSinks>();
const { heads, tails } = proxyActivities<typeof acts>({ startToCloseTimeout: "10 seconds" });

export const NAMES = [
  "process", "fetch", "XMLHttpRequest", "WebSocket", "require", "Buffer", "crypto", "performance",
  "setTimeout", "setInterval", "setImmediate", "queueMicrotask", "Date", "Math", "globalThis", "eval",
  "Function", "WeakRef", "FinalizationRegistry", "SharedArrayBuffer", "Atomics", "console",
  // Not in A1 §7.1, checked because Node 26 ships them as globals:
  "Temporal", "structuredClone", "navigator", "AbortController",
] as const;

function attempt(f: () => unknown): string {
  try {
    const v = f();
    return `ok:${typeof v === "object" ? JSON.stringify(v) : String(v)}`;
  } catch (e) {
    return `throws:${(e as Error).name}: ${(e as Error).message.slice(0, 90)}`;
  }
}

export async function sandboxProbe(): Promise<Record<string, unknown>> {
  const g = globalThis as unknown as Record<string, unknown>;
  // typeof through a computed key, so webpack cannot constant-fold it.
  const viaGlobalThis: Record<string, string> = {};
  for (const n of NAMES) viaGlobalThis[n] = typeof g[n];
  // typeof as source code would write it (webpack may rewrite some of these at bundle time).
  const bare: Record<string, string> = {
    process: typeof process, fetch: typeof fetch, XMLHttpRequest: typeof XMLHttpRequest, WebSocket: typeof WebSocket,
    require: typeof require, Buffer: typeof Buffer, crypto: typeof crypto, performance: typeof performance,
    setTimeout: typeof setTimeout, setInterval: typeof setInterval, setImmediate: typeof setImmediate,
    queueMicrotask: typeof queueMicrotask, Date: typeof Date, "Math.random": typeof Math.random,
    globalThis: typeof globalThis, eval: typeof eval, Function: typeof Function, WeakRef: typeof WeakRef,
    FinalizationRegistry: typeof FinalizationRegistry, SharedArrayBuffer: typeof SharedArrayBuffer,
    Atomics: typeof Atomics, console: typeof console,
  };
  const behaviour = {
    "new WeakRef({})": attempt(() => new WeakRef({})),
    "new FinalizationRegistry(()=>{})": attempt(() => new FinalizationRegistry(() => {})),
    "performance.now()": attempt(() => (g.performance as { now(): number } | undefined)?.now()),
    "crypto.getRandomValues": attempt(() => (g.crypto as Crypto | undefined)?.getRandomValues(new Uint8Array(2))),
    "crypto.randomUUID()": attempt(() => (g.crypto as Crypto | undefined)?.randomUUID()),
    "Temporal.Now.instant()": attempt(() => String((g.Temporal as { Now: { instant(): unknown } } | undefined)?.Now.instant())),
    "eval('1+1')": attempt(() => (g.eval as (s: string) => unknown)("1+1")),
    "new Function('return 2')()": attempt(() => new Function("return 2")()),
    "process.env": attempt(() => typeof (g.process as { env?: unknown } | undefined)?.env),
  };
  const d1 = Date.now();
  const d2 = Date.now();
  const iso1 = new Date().toISOString();
  const r1 = Math.random();
  const r2 = Math.random();
  // Make the command sequence depend on Math.random and Date, so a replay that saw other values would diverge.
  const branch1 = r1 < 0.5 ? await heads() : await tails();
  await sleep(1500);
  const d3 = Date.now();
  const r3 = Math.random();
  const branch2 = d3 % 2 === 0 ? await heads() : await tails();
  const values = { d1, d2, iso1, r1, r2, d3, r3, branch1, branch2, d3MinusD1: d3 - d1 };
  probe.record("values", JSON.stringify(values));
  return { viaGlobalThis, bare, behaviour, values };
}
