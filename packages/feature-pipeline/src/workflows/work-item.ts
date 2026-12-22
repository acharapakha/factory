// Temporal WorkItemWorkflow: interprets the pure pipeline reducer and invokes every
// activity, child workflow, signal and Update exclusively through ./generated/calls.ts.

import { condition, setHandler } from "@temporalio/workflow";
import {
  callActivity,
  cancelExternal,
  executeChild,
  receiveSignal,
  receiveUpdate,
  signalExternal,
} from "./generated/calls.ts";
import {
  type CommandLogEntry,
  createPipelineState,
  type PipelineCommand,
  type PipelineInit,
  type PipelineState,
  stepPipeline,
} from "./reducer.ts";

const ACTIVITY_OPTIONS = { startToCloseTimeout: "1 minute" } as const;

/** Dispatches one emitted contract call through the generated calls.ts functions with literal names. */
async function dispatchCall(entry: CommandLogEntry): Promise<unknown> {
  switch (entry.contract) {
    case "intake.prepareAdmission.v1":
      return callActivity("intake.prepareAdmission.v1", ACTIVITY_OPTIONS, entry.payload);
    case "releases.resolveItemManifest.v1":
      return callActivity("releases.resolveItemManifest.v1", ACTIVITY_OPTIONS, entry.payload);
    case "releases.resolveRuntime.v1":
      return callActivity("releases.resolveRuntime.v1", ACTIVITY_OPTIONS, entry.payload);
    case "releases.checkMigration.v1":
      return callActivity("releases.checkMigration.v1", ACTIVITY_OPTIONS, entry.payload);
    case "lease.acquire.v1":
      return callActivity("lease.acquire.v1", ACTIVITY_OPTIONS, entry.payload);
    case "gate.assess.v1":
      return callActivity("gate.assess.v1", ACTIVITY_OPTIONS, entry.payload);
    case "approval.request.v1":
      return callActivity("approval.request.v1", ACTIVITY_OPTIONS, entry.payload);
    case "effect.propose.v1":
      return callActivity("effect.propose.v1", ACTIVITY_OPTIONS, entry.payload);
    case "effect.dispatch.v1":
      return callActivity("effect.dispatch.v1", ACTIVITY_OPTIONS, entry.payload);
    case "effect.probe.v1":
      return callActivity("effect.probe.v1", ACTIVITY_OPTIONS, entry.payload);
    case "effect.reconcile.v1":
      return callActivity("effect.reconcile.v1", ACTIVITY_OPTIONS, entry.payload);
    case "publication.plan.v1":
      return callActivity("publication.plan.v1", ACTIVITY_OPTIONS, entry.payload);
    case "publication.readBack.v1":
      return callActivity("publication.readBack.v1", ACTIVITY_OPTIONS, entry.payload);
    case "intake.admitLinked.v1":
      return callActivity("intake.admitLinked.v1", ACTIVITY_OPTIONS, entry.payload);
    case "knowledge.recordAdr.v1":
      return callActivity("knowledge.recordAdr.v1", ACTIVITY_OPTIONS, entry.payload);
    case "checkIn.assess.v1":
      return callActivity("checkIn.assess.v1", ACTIVITY_OPTIONS, entry.payload);
    case "messaging.redirect.v1":
      return callActivity("messaging.redirect.v1", ACTIVITY_OPTIONS, entry.payload);
    case "recovery.checkDivergence.v1":
      return callActivity("recovery.checkDivergence.v1", ACTIVITY_OPTIONS, entry.payload);
    case "session.RunWorkflow.v1":
      return executeChild("session.RunWorkflow.v1", {
        workflowId: entry.target ?? "run",
        args: [entry.payload],
      });
    case "humanDesk.HumanStepWorkflow.v1":
      if (entry.kind === "cancel") {
        await cancelExternal("humanDesk.HumanStepWorkflow.v1", entry.target ?? "human-step");
        return undefined;
      }
      return executeChild("humanDesk.HumanStepWorkflow.v1", {
        workflowId: entry.target ?? "human-step",
        args: [entry.payload],
      });
    case "session.runFenced.v1":
      await signalExternal("session.runFenced.v1", entry.target ?? "run", entry.payload);
      return undefined;
  }
}

export async function WorkItemWorkflow(init: PipelineInit): Promise<PipelineState> {
  let state = createPipelineState(init);
  const queue: PipelineCommand[] = [];

  setHandler(receiveSignal("pipeline.intakeReceived.v1"), (payload: unknown) => {
    const intakeRef = typeof payload === "string" ? payload : "intake";
    queue.push({ type: "intake_received", intakeRef });
  });

  setHandler(receiveUpdate("pipeline.ownerCommand.v1"), (payload: unknown) => {
    if (payload !== "pause" && payload !== "resume" && payload !== "cancel") {
      return { accepted: false, error: "invalid_owner_command_action" };
    }
    const res = stepPipeline(state, { type: "owner_command", action: payload });
    if (res.ok) {
      state = res.value.state;
      return { accepted: true, tag: state.item.tag };
    }
    return { accepted: false, error: res.error };
  });

  while (
    state.item.tag !== "delivered" &&
    state.item.tag !== "failed" &&
    state.item.tag !== "closed" &&
    state.item.tag !== "cancelled"
  ) {
    await condition(() => queue.length > 0 || state.item.tag === "cancelled");
    const next = queue.shift();
    if (next === undefined) continue;
    const res = stepPipeline(state, next);
    if (!res.ok) continue;
    state = res.value.state;
    for (const entry of res.value.calls) {
      await dispatchCall(entry);
    }
  }

  return state;
}
