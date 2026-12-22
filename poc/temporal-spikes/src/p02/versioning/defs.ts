// P02-T01 workflows, built twice (A and B) from this one definition: only the build code differs.
// V4: `item` continues-as-new plainly or as a migration (initialVersioningBehavior AUTO_UPGRADE).
// V6: `parent` starts an abandon-policy `humanStep` child, continues-as-new, then signals the child by ID.
// V8: `hostCall` runs one activity on a separate (runner) task queue.
import {
  condition,
  continueAsNew,
  defineQuery,
  defineSignal,
  getExternalWorkflowHandle,
  makeContinueAsNewFunc,
  ParentClosePolicy,
  proxyActivities,
  setHandler,
  setWorkflowOptions,
  startChild,
  workflowInfo,
} from "@temporalio/workflow";

export type Next = "can" | "migrate" | "done";
export interface ItemState {
  n: number;
  log: string[];
  migration?: { fromBuild: string; toBuild: string; atN: number };
}

export const next = defineSignal<[Next]>("next");
export const answer = defineSignal<[string]>("answer");
export const proceed = defineSignal("proceed");
export const stateQuery = defineQuery<ItemState>("state");

const { step } = proxyActivities<{ step(name: string): Promise<string> }>({ startToCloseTimeout: "10s" });

export function build(code: "A" | "B") {
  async function item(state: ItemState): Promise<ItemState> {
    let pending: Next | undefined;
    setHandler(next, (m) => {
      pending = m;
    });
    setHandler(stateQuery, () => state);
    // Arrival of a migration: the new build records that it took the item over (the ItemMigration record).
    if (state.migration && state.migration.toBuild === "?") state.migration = { ...state.migration, toBuild: code };
    state.log.push(`run n=${state.n} code=${code} ${await step(`n=${state.n}`)}`);
    await condition(() => pending !== undefined);
    state.log.push(`signal=${pending} targetVersionChanged=${workflowInfo().targetWorkerDeploymentVersionChanged}`);
    if (pending === "done") return state;
    const carried: ItemState = { ...state, n: state.n + 1 };
    if (pending === "can") return continueAsNew<typeof item>(carried);
    return makeContinueAsNewFunc<typeof item>({ initialVersioningBehavior: "AUTO_UPGRADE" })({
      ...carried,
      migration: { fromBuild: code, toBuild: "?", atN: state.n },
    });
  }
  setWorkflowOptions({ versioningBehavior: "PINNED" }, item);

  async function humanStep(): Promise<string> {
    let got: string | undefined;
    setHandler(answer, (a) => {
      got = a;
    });
    await condition(() => got !== undefined);
    return `answered "${got}" on code=${code}`;
  }
  setWorkflowOptions({ versioningBehavior: "PINNED" }, humanStep);

  async function parent(round: number, childId: string): Promise<string> {
    if (round === 0) {
      await startChild(humanStep, { workflowId: childId, parentClosePolicy: ParentClosePolicy.ABANDON });
      return continueAsNew<typeof parent>(1, childId);
    }
    let go = false;
    setHandler(proceed, () => {
      go = true;
    });
    await condition(() => go);
    await getExternalWorkflowHandle(childId).signal(answer, `from parent run ${workflowInfo().runId.slice(-8)}`);
    return `parent round ${round} code=${code} signalled ${childId}`;
  }
  setWorkflowOptions({ versioningBehavior: "PINNED" }, parent);

  async function hostCall(hostQueue: string): Promise<string> {
    const { hostStep } = proxyActivities<{ hostStep(from: string): Promise<string> }>({
      taskQueue: hostQueue,
      startToCloseTimeout: "10s",
      scheduleToStartTimeout: "60s",
    });
    return hostStep(`code=${code}`);
  }
  setWorkflowOptions({ versioningBehavior: "PINNED" }, hostCall);

  return { item, humanStep, parent, hostCall };
}
