// A worker runtime bound to the generated contract types. The binding compiling is the proof that the
// port's value slots accept them; the test shows contract-valid values flow through a turn.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type AssignmentId,
  type Fence,
  type Id,
  type Labels,
  type ProjectId,
  type QuotaObservation,
  type RequestIdentity,
  validateLabels,
} from "@acharapakha/factory-contracts";
import type {
  RuntimeEvent,
  RuntimeValues,
  SessionSpec,
  TurnInput,
  WorkerRuntime,
} from "@acharapakha/factory-ports/worker-runtime";
import { orderProblem } from "@acharapakha/factory-ports/worker-runtime/conformance";
import { aFence, aLogicalTurn } from "../src/index.ts";

interface GeneratedValues extends RuntimeValues {
  readonly project: ProjectId;
  readonly assignment: AssignmentId;
  readonly fence: Fence;
  readonly labels: Labels;
  readonly ref: Id;
  readonly requestIdentity: RequestIdentity;
  readonly account: Id;
  readonly quota: QuotaObservation;
  readonly capabilities: { readonly transport: string };
  readonly probeInput: { readonly pin: string };
  readonly probeResult: { readonly verdict: "pass" | "fail" };
  readonly sessionRef: Id;
}

// Why: a connector binds the port to generated types; a slot the types cannot fill would stop it compiling.
test("a runtime over generated contract values takes a spec and a turn built from them", async () => {
  const labels: unknown = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
  assert.ok(validateLabels(labels));
  const turn = aLogicalTurn();
  const fence = aFence();
  const spec: SessionSpec<GeneratedValues> = {
    project: turn.projectId,
    assignment: turn.assignmentId,
    fence,
    assembly: "assembly-1",
    workspace: { kind: "none" },
    harnessHome: "/home/agent",
    gatewayUrl: "http://gateway.invalid/mcp",
    rulesPath: "/rules",
    skillsPath: "/skills",
    profile: { model: "model-a", effort: "medium" },
    ceiling: "ceiling-1",
    labels,
  };
  const input: TurnInput<GeneratedValues> = {
    sequence: turn.logicalTurnSeq,
    batch: "batch-1",
    objective: { ref: "objective-1", text: "work" },
    messages: [{ id: "message-1", labels, body: "hello" }],
    possiblySeen: false,
    abandoned: [{ logicalTurn: turn, publicationSlot: 1 }],
  };
  const seen: Fence[] = [];
  const runtime: WorkerRuntime<GeneratedValues> = {
    provider: "stand-in",
    capabilities: () => ({ transport: "test" }),
    health: async () => ({ status: "ready", checkId: "local_ready" }),
    probe: async () => ({ verdict: "pass" }),
    start: async (given) => ({
      turn: async function* (): AsyncGenerator<RuntimeEvent<GeneratedValues>> {
        seen.push(given.fence);
        yield { type: "session.started", nativeSessionId: "native-1", cliVersion: "1.0.0" };
        yield { type: "turn.completed", stopReason: "end" };
      },
      interrupt: async () => {},
      close: async () => {},
    }),
    resume: async (_ref, given) => runtime.start(given),
  };
  const handle = await runtime.start(spec);
  const events: RuntimeEvent<GeneratedValues>[] = [];
  for await (const event of handle.turn(input)) events.push(event);
  assert.equal(orderProblem(events), undefined);
  assert.deepEqual(seen, [fence]);
});
