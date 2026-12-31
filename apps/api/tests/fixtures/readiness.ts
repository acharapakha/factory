import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { Client } from "pg";
import { fixtureCleanups } from "./folder.ts";

export function boot() {
  const root = mkdtempSync(join(tmpdir(), "factory-ready-"));
  fixtureCleanups.push(() => rmSync(root, { recursive: true }));
  const file = join(root, "ready");
  const bootId = randomUUID();
  let previous: readonly string[] = [];
  return {
    env: { FACTORY_BOOT_ID: bootId, FACTORY_READINESS_FILE: file },
    publish(ready: readonly string[], id = bootId, served = ready.length ? ready : previous, more = {}) {
      writeFileSync(`${file}.next`, JSON.stringify({ bootId: id, served, ready, ...more }), { mode: 0o600 });
      renameSync(`${file}.next`, file);
      previous = served;
    },
  };
}

export async function waiting(operator: Client, count: number) {
  const text = `with recursive behind(pid) as (select pg_backend_pid() union
      select l.pid from pg_locks l join behind b on pg_blocking_pids(l.pid) @> array[b.pid] where not l.granted)
      select count(*)::int-1 as n from behind`;
  for (const deadline = Date.now() + 30_000; (await operator.query(text)).rows[0]?.n !== count; ) {
    expect(Date.now() < deadline, "The sessions did not wait for each other").toBeTruthy();
    await setTimeout(10);
  }
}
