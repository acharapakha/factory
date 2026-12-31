import type { ProjectId } from "@acharapakha/factory-contracts";
import type { ProjectTemporalClient } from "@acharapakha/factory-platform/temporal";
import type { MemoryTemporal } from "@acharapakha/factory-testkit/memory-temporal";

export function memoryClient(env: MemoryTemporal, projectId: ProjectId): ProjectTemporalClient {
  const started = new Set<string>();
  const known = (workflowId: string) => started.has(workflowId);
  async function closed(workflowId: string) {
    return Boolean((await env.getHandle(workflowId).describe()).closeTime);
  }
  return {
    projectId,
    namespace: env.namespace,
    async start({ workflowId, taskQueue }, workflow, input) {
      const handle = await env.start(workflow, { workflowId, taskQueue, args: [input] });
      started.add(workflowId);
      return { workflowId, firstExecutionRunId: handle.firstExecutionRunId };
    },
    async signalWithStart({ workflowId, taskQueue }, workflow, input, signal, payload) {
      const result = await env.signalWithStart(workflow, {
        workflowId,
        taskQueue,
        args: [input],
        signal,
        signalArgs: [payload],
        workflowIdReusePolicy: "REJECT_DUPLICATE",
      });
      started.add(workflowId);
      return { workflowId, firstExecutionRunId: result.signaledRunId };
    },
    async signal({ workflowId }, signal, payload) {
      if (await closed(workflowId)) throw Object.assign(new Error("Closed workflow"), { code: 5 });
      await env.getHandle(workflowId).signal(signal, payload);
    },
    async update({ workflowId }, update, input) {
      if (await closed(workflowId)) throw Object.assign(new Error("Closed workflow"), { code: 5 });
      return { state: "completed", result: await env.getHandle(workflowId).executeUpdate(update, { args: [input] }) };
    },
    async lookup({ workflowId }) {
      return known(workflowId) && (await closed(workflowId)) ? "closed" : "absent";
    },
    async inspect({ workflowId }) {
      return (await closed(workflowId)) ? { state: "closed", started: [] } : { state: "open" };
    },
    query: async ({ workflowId }, name) => ((await closed(workflowId)) ? null : env.getHandle(workflowId).query(name)),
    position: async () => null,
    endAt: async () => false,
    describe: ({ workflowId }) => env.getHandle(workflowId).describe(),
    result: ({ workflowId }) => env.getHandle(workflowId).result(),
  };
}
