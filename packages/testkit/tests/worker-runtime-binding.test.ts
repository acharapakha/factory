// A worker runtime bound to the generated contract types. The binding compiling is the proof that the
// port's value slots accept them; the test shows contract-valid values flow through a turn.

import { describe, expect, it } from "bun:test";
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
import { aFence, aLogicalTurn } from "@acharapakha/factory-testkit";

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

describe("worker runtime binding", () => {
  // Why: a connector binds the port to generated types; a slot the types cannot fill would stop it compiling.
  it("a runtime over generated contract values takes a spec and a turn built from them", async () => {
    const labels: unknown = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    if (!validateLabels(labels)) expect.unreachable();
    const turn = aLogicalTurn();
    const fence = aFence();
    const spec: SessionSpec<GeneratedValues> = {
      project: turn.projectId,
      assignment: turn.assignmentId,
      fence,
      assembly: "assembly-1",
      workspace: { kind: "none" },
      runDir: "/private/run-1",
      gatewayUrl: "http://gateway.invalid/mcp",
      prompt: "Work in /workspace.",
      workspaceToolsUrl: "http://127.0.0.1:8081/mcp",
      profile: { model: "model-a", effort: "medium" },
      ceiling: "ceiling-1",
    };
    // @ts-expect-error only individual messages carry labels
    ({ ...spec, labels }) satisfies SessionSpec<GeneratedValues>;
    // A container home cannot substitute for the private host directory.
    const { runDir: _runDir, ...withoutRunDir } = spec;
    const legacy = { ...withoutRunDir, harnessHome: "/home/agent" };
    // @ts-expect-error a host launch requires runDir
    legacy satisfies SessionSpec<GeneratedValues>;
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
    expect(orderProblem(events)).toBe(undefined);
    expect(seen).toStrictEqual([fence]);
  });
});
