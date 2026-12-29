import { expect } from "bun:test";
import { once } from "node:events";
import type { ActorRef } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { testChannelRules, testRunRules } from "@acharapakha/factory-testkit";
import * as db from "../src/index.ts";

export type TurnWrite =
  | { kind: "fence"; request: Parameters<typeof db.fenceAttempt>[1] }
  | { kind: "reserve"; request: Parameters<typeof db.reserveTurn>[1] }
  | { kind: "abandon"; request: Parameters<typeof db.abandonTurn>[1] }
  | { kind: "bind"; request: Parameters<typeof db.bindBatch>[1]; batch: Parameters<typeof db.bindBatch>[2] }
  | { kind: "stage"; request: Parameters<typeof db.stageMessage>[1]; proposal: Parameters<typeof db.stageMessage>[2] }
  | { kind: "checkpoint"; request: Parameters<typeof db.commitTurn>[1]; prepared: Parameters<typeof db.commitTurn>[2] }
  | {
      kind: "admit";
      request: Parameters<typeof db.admitCapacitySlot>[1];
      grant: Parameters<typeof db.admitCapacitySlot>[2];
    }
  | { kind: "release"; request: Parameters<typeof db.releaseCapacitySlot>[1]; at: string };

/** Both processes make the same call, including the inputs that the worker normally supplies. */
export function write(ctx: db.ProjectContext, call: TurnWrite) {
  switch (call.kind) {
    case "fence":
      return db.fenceAttempt(ctx, call.request, testRunRules);
    case "reserve":
      return db.reserveTurn(ctx, call.request, testRunRules);
    case "abandon":
      return db.abandonTurn(ctx, call.request, testRunRules);
    case "bind":
      return db.bindBatch(ctx, call.request, call.batch, testChannelRules, digest("objective"));
    case "stage":
      return db.stageMessage(ctx, call.request, call.proposal, testChannelRules);
    case "checkpoint":
      return db.commitTurn(ctx, call.request, call.prepared, testChannelRules);
    case "admit":
      return db.admitCapacitySlot(ctx, call.request, call.grant);
    case "release":
      return db.releaseCapacitySlot(ctx, call.request, call.at);
  }
}

if (import.meta.main) {
  if (!process.send) expect.unreachable();
  const [{ port, worker, projectId }] = (await once(process, "message")) as [
    { port: number; worker: ActorRef; projectId: string },
  ];
  const password = process.env.FACTORY_APP_PASSWORD;
  if (!password) expect.unreachable();
  const dbs = db.openRepositories({
    host: "127.0.0.1",
    port,
    database: "factory",
    password: { revealText: () => password },
    max: 1,
    ready: { open: true },
  });
  const scope = await dbs.resolveScope(worker, projectId);
  if (!scope.ok) expect.unreachable();
  process.send("ready");
  const [call] = (await once(process, "message")) as [TurnWrite];
  await write(scope.value, call);
  expect.unreachable("The worker received an answer before it was killed");
}
