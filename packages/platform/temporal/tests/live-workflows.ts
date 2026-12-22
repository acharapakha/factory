// Minimal workflows bundled only by the live Temporal isolation test (temporal.live.ts).
// Uses plain functions so no extra workflow-SDK import is needed for the isolation echo workflow;
// the host-dispatch workflow uses Temporal's global workflow proxy when bundled by @temporalio/worker.

export interface EchoInput {
  readonly projectId: string;
  readonly itemId: string;
  readonly canary: string;
}

export async function echoItemWorkflow(input: EchoInput): Promise<EchoInput> {
  return { projectId: input.projectId, itemId: input.itemId, canary: input.canary };
}
