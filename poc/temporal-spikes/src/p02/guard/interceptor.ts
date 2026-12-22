// P02-T02 workflow interceptor module: reports every emitted command's input payloads to the `argsGuard` sink.
// It runs inside the workflow sandbox, so it only converts arguments to payloads; hashing happens in the sink.
import {
  defaultPayloadConverter,
  type Next,
  proxySinks,
  type Sinks,
  type WorkflowInterceptorsFactory,
  type WorkflowOutboundCallsInterceptor,
} from "@temporalio/workflow";

export type CommandKind = "activity" | "child" | "signal" | "continueAsNew";
export interface EmittedPayload {
  encoding: number[];
  data: number[];
}
export interface Emitted {
  kind: CommandKind;
  seq: number | null;
  name: string;
  payloads: EmittedPayload[];
}
export interface GuardSinks extends Sinks {
  argsGuard: { emit(cmd: Emitted): void };
}

const { argsGuard } = proxySinks<GuardSinks>();
const toPayloads = (args: readonly unknown[]): EmittedPayload[] =>
  args.map((a) => {
    const p = defaultPayloadConverter.toPayload(a);
    return { encoding: Array.from(p.metadata?.encoding ?? []), data: Array.from(p.data ?? []) };
  });

const outbound: WorkflowOutboundCallsInterceptor = {
  scheduleActivity(input, next: Next<WorkflowOutboundCallsInterceptor, "scheduleActivity">) {
    argsGuard.emit({ kind: "activity", seq: input.seq, name: input.activityType, payloads: toPayloads(input.args) });
    return next(input);
  },
  startChildWorkflowExecution(input, next: Next<WorkflowOutboundCallsInterceptor, "startChildWorkflowExecution">) {
    const args = input.options.args ?? [];
    argsGuard.emit({ kind: "child", seq: input.seq, name: input.workflowType, payloads: toPayloads(args) });
    return next(input);
  },
  signalWorkflow(input, next: Next<WorkflowOutboundCallsInterceptor, "signalWorkflow">) {
    argsGuard.emit({ kind: "signal", seq: input.seq, name: input.signalName, payloads: toPayloads(input.args) });
    return next(input);
  },
  continueAsNew(input, next: Next<WorkflowOutboundCallsInterceptor, "continueAsNew">) {
    const name = input.options.workflowType;
    argsGuard.emit({ kind: "continueAsNew", seq: null, name, payloads: toPayloads(input.args) });
    return next(input);
  },
};

export const interceptors: WorkflowInterceptorsFactory = () => ({ outbound: [outbound] });
