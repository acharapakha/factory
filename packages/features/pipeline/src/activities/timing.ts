import { type ProjectContext, recordWorkInterval, type WorkInterval } from "@acharapakha/factory-platform-db";

interface Source {
  namespace: string;
  workflowType: string;
  workflowId: string;
  parent?: { namespace: string; workflowId: string };
}

const MAX_PENDING = 64;

/** One writer for the project. Slow storage can lose observations, never tie up the control pool. */
export function workflowTiming(context: ProjectContext, namespace: string, write = recordWorkInterval) {
  let pending = 0;
  let tail = Promise.resolve();
  function record(source: Source, interval: WorkInterval) {
    // The slot may precede assembly. Only the parent can name the item at that point.
    if (
      pending >= MAX_PENDING ||
      source.namespace !== namespace ||
      interval.projectId !== context.projectId ||
      source.workflowType !== "session.RunWorkflow.v1" ||
      source.parent?.namespace !== namespace ||
      source.parent.workflowId !== `wi/${interval.itemId}` ||
      (interval.kind !== "slot" && interval.kind !== "preparation" && interval.kind !== "run_turn") ||
      source.workflowId !== `run/${interval.fence.runId}`
    )
      return;
    pending++;
    // Let storage compare repeated calls, including a retry of a failed workflow task.
    tail = tail.then(async () => {
      try {
        await write(context, interval);
      } catch {
        // A missing interval is a gap. Do not retry or report workflow data.
      } finally {
        pending--;
      }
    });
    return tail;
  }

  return { timing: { run: { fn: record } } };
}
