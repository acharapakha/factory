// P02-T02 workflow, built three times: `a` (base), `b-args` (same activity, changed argument),
// `b-child` (same child workflow, changed argument). Each command kind the args guard covers is emitted once:
// an activity, a child workflow start, a signal to that child, and a continue-as-new.
import {
  condition,
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
  startChild,
  workflowInfo,
} from "@temporalio/workflow";

export const ping = defineSignal<[string]>("ping");
const { step } = proxyActivities<{ step(name: string): Promise<string> }>({ startToCloseTimeout: "10s" });

export async function echo(arg: string): Promise<string> {
  let got: string | undefined;
  setHandler(ping, (p) => {
    got = p;
  });
  await condition(() => got !== undefined);
  return `${arg}+${got}`;
}

export function build(variant: { stepArg: string; childArg: string }) {
  async function guarded(round: number): Promise<string[]> {
    if (round > 0) return [`round ${round}`];
    const out = [await step(variant.stepArg)];
    const child = await startChild(echo, {
      workflowId: `${workflowInfo().workflowId}-child`,
      args: [variant.childArg],
    });
    await child.signal(ping, "x");
    out.push(await child.result());
    return continueAsNew<typeof guarded>(round + 1);
  }
  return { guarded, echo };
}
