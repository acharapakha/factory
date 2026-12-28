import type { MainVerificationRequest, RepairVerificationRequest } from "@acharapakha/factory-contracts";
import { CI_WAIT, REPAIR_LIMIT, repairDecision, repairStartDecision } from "./decisions.ts";
import { orNull } from "./io.ts";
import type { ItemRun } from "./item-run.ts";

// A late answer may still commit a start or proof. Neither needs the original workflow to remain open.
async function untilCancel<T>(run: ItemRun, call: Promise<T>, limit?: number) {
  let done = false;
  const mark = () => {
    done = true;
  };
  call.then(mark, mark);
  const cancelled = () => run.state.item.tag === "stopping";
  await run.settle(() => done || cancelled(), limit);
  return done && !cancelled() ? call : null;
}

// A pause holds delivery, as during verification. A cancel leaves the independent item alone.
export async function beginRepair(run: ItemRun, input: MainVerificationRequest, started: number) {
  const cancelled = () => run.state.item.tag === "stopping";
  const red = { next: "red" } as const;
  while (!cancelled()) {
    const answer = await untilCancel(run, orNull(run.call.startRepair(input)));
    const elapsed = Date.now() - started;
    const decision = repairStartDecision(answer, elapsed);
    if (decision.next === "recheck") {
      await run.settle(cancelled, Math.min(CI_WAIT.pollMs, CI_WAIT.maxMs - elapsed));
      return cancelled() ? red : decision;
    }
    if (decision.next !== "retry") return decision;
    await run.settle(cancelled, decision.ms);
    if (Date.now() - started >= CI_WAIT.maxMs) return red;
  }
  return red;
}

export async function waitForRepair(run: ItemRun, input: RepairVerificationRequest) {
  const started = Date.now();
  const cancelled = () => run.state.item.tag === "stopping";
  while (!cancelled()) {
    const remaining = started + REPAIR_LIMIT - Date.now();
    if (remaining <= 0) return false;
    // Poll calls have a one minute schedule-to-close limit. Only the last one may need a shorter timer.
    const answer = await untilCancel(
      run,
      orNull(run.call.verifyRepair(input)),
      remaining < 60_000 ? remaining : undefined,
    );
    if (cancelled()) return false;
    const decision = repairDecision(answer, Date.now() - started);
    if (decision.next !== "wait") return decision.next === "verified";
    await run.settle(cancelled, decision.ms);
  }
  return false;
}
