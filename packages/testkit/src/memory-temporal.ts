import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import {
  DefaultLogger,
  type History,
  defaultPayloadConverter as payload,
  type WorkerOptions,
} from "@temporalio/worker";
import { Activity } from "@temporalio/worker/lib/activity";
import type { Workflow, WorkflowCreateOptions, WorkflowCreator } from "@temporalio/worker/lib/workflow/interface";
import { ReusableVMWorkflowCreator } from "@temporalio/worker/lib/workflow/reusable-vm";
import { VMWorkflowCreator } from "@temporalio/worker/lib/workflow/vm";
import { WorkflowCodecRunner } from "@temporalio/worker/lib/workflow-codec-runner";

type Activation = Parameters<Workflow["activate"]>[0];
type Job = NonNullable<Activation["jobs"]>[number];
type Completion = Awaited<ReturnType<Workflow["activate"]>>;
type Command = NonNullable<NonNullable<Completion["successful"]>["commands"]>[number];
type Event = NonNullable<History["events"]>[number];
type Failure = NonNullable<NonNullable<Command["failWorkflowExecution"]>["failure"]>;
type Payload = ReturnType<typeof payload.toPayload>;
type Info = WorkflowCreateOptions["info"];
type ActivityArgs = ConstructorParameters<typeof Activity>;
type Timestamp = NonNullable<Activation["timestamp"]>;
type Long = NonNullable<Event["eventId"]>;

// Resolve the same SDK converters and protobuf Long as the installed worker.
const sdk = createRequire(import.meta.resolve("@temporalio/worker"));
const {
  defaultFailureConverter: failure,
  noopMetricMeter,
  TypedSearchAttributes,
  ActivityCancellationDetails,
}: {
  defaultFailureConverter: ActivityArgs[2]["failureConverter"];
  noopMetricMeter: ActivityArgs[8];
  TypedSearchAttributes: new () => Info["typedSearchAttributes"];
  ActivityCancellationDetails: new (details: { cancelRequested: boolean }) => Parameters<Activity["cancel"]>[1];
} = sdk("@temporalio/common");
const {
  msToTs,
  tsToMs,
  msToNumber,
}: {
  msToTs: (ms: number) => Timestamp;
  tsToMs: (ts: Timestamp) => number;
  msToNumber: (ms: number | string) => number;
} = sdk("@temporalio/common/lib/time");
const Long: { fromNumber: (n: number) => Long } = sdk("long");
const {
  WorkflowFailedError,
  WorkflowUpdateFailedError,
}: {
  WorkflowFailedError: new (
    message: string,
    cause: Error,
    retry: "RETRY_POLICY_NOT_SET" | "NON_RETRYABLE_FAILURE",
  ) => Error;
  WorkflowUpdateFailedError: new (message: string, cause: Error) => Error;
} = sdk("@temporalio/client");
const logger = new DefaultLogger("ERROR");
const bundles = new Map<string, Promise<{ code: string }>>();

// The SDK entrypoint loads workflow modules after initRuntime has installed the activator.
// Keep the same import hooks and global overrides in a browser bundle with no host imports.
export function workflowBundle(
  path: string,
  interceptors: string[] = [],
  replacement?: readonly [from: string, to: string],
) {
  const key = JSON.stringify([path, interceptors, replacement]);
  let cached = bundles.get(key);
  if (!cached) {
    cached = build(path, interceptors, replacement);
    bundles.set(key, cached);
  }
  return cached;
}
async function build(
  path: string,
  interceptors: string[],
  replacement: readonly [from: string, to: string] | undefined,
) {
  const load = (name: string) => `require(${JSON.stringify(name)})`;
  const result = await Bun.build({
    entrypoints: ["memory-workflows.js"],
    target: "browser",
    format: "iife",
    plugins: [
      {
        name: "temporal",
        setup(builder) {
          if (replacement) {
            const [from, to] = replacement;
            builder.onResolve({ filter: /\.ts$/ }, ({ path }) => (path === from ? { path: to } : undefined));
          }
          builder.onResolve({ filter: /^memory-workflows\.js$|^__temporal_custom_/ }, ({ path }) => ({
            path,
            namespace: "temporal",
          }));
          builder.onLoad({ filter: /.*/, namespace: "temporal" }, ({ path: name }) => ({
            loader: "js",
            contents: name.startsWith("__")
              ? "module.exports = {}"
              : `
const api=${load(sdk.resolve("@temporalio/workflow/internal/worker-interface"))}
${load(sdk.resolve("@temporalio/workflow/internal/global-overrides"))}.overrideGlobals()
globalThis.__TEMPORAL__={api,preloadModules(){},importWorkflows:()=>${load(path)},importInterceptors:()=>[${interceptors.map(load)}]}
`,
          }));
        },
      },
    ],
  });
  const [bundle] = result.outputs;
  if (!bundle) throw new Error("Missing workflow bundle");
  return { code: await bundle.text() };
}

function createWorkflowVM(bundle: { code: string }, names: readonly string[], reuseV8Context?: boolean) {
  const workflow = {
    ...bundle,
    filename: "memory-workflows.js",
    sourceMap: { file: "memory-workflows.js", version: 3, sources: [], names: [], mappings: "" },
  };
  const registered = new Set(names);
  return reuseV8Context
    ? ReusableVMWorkflowCreator.create(workflow, 5000, registered)
    : VMWorkflowCreator.create(workflow, 5000, registered);
}

type Start = {
  workflowId: string;
  workflowIdReusePolicy?: "REJECT_DUPLICATE";
  taskQueue: string;
  args: unknown[];
  memo?: Record<string, unknown>;
  workflowExecutionTimeout?: string;
};
type Queue = Pick<WorkerOptions, "taskQueue" | "sinks" | "dataConverter"> & {
  activities: Record<string, NonNullable<ActivityArgs[1]>>;
  interceptors?: ActivityArgs[9];
};
type Parent = { run: Run; child: NonNullable<Command["startChildWorkflowExecution"]> };
type Task = { activation: Activation; commands: Command[]; usedInternalFlags: number[] };
type Alarm = { at: number; fire: () => void };
const encode = (value: unknown) => payload.toPayload(value);
function decode<T>(value: Payload | undefined | null): T {
  if (!value) throw new Error("Missing payload");
  return payload.fromPayload<T>(value);
}
const duration = (value: Timestamp | null | undefined, fallback = 0) => (value ? tsToMs(value) : fallback);
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

class Run {
  readonly jobs: Job[] = [];
  readonly events: Event[] = [];
  readonly tasks: Task[] = [];
  readonly children = new Map<number, Run>();
  readonly timers = new Map<number, () => void>();
  readonly activities = new Map<number, () => void>();
  readonly alarms = new Set<Alarm>();
  readonly options: WorkflowCreateOptions;
  readonly parent: Parent | undefined;
  vm?: Workflow;
  closeTime?: Date;
  status = "RUNNING";
  result?: Payload | null;
  failure?: Failure;
  next?: Run;
  constructor(
    workflowType: string,
    workflowId: string,
    taskQueue: string,
    now: number,
    namespace: string,
    parent?: Parent,
    previous?: Run,
  ) {
    const runId = crypto.randomUUID();
    const first = previous?.options.info;
    this.parent = parent;
    this.options = {
      now,
      randomnessSeed: Array.from(crypto.getRandomValues(new Uint8Array(8))),
      showStackTraceSources: false,
      info: {
        workflowId,
        workflowType,
        runId,
        taskQueue,
        namespace,
        attempt: 1,
        searchAttributes: {},
        typedSearchAttributes: new TypedSearchAttributes(),
        firstExecutionRunId: first?.firstExecutionRunId ?? runId,
        originalExecutionRunId: runId,
        ...(first && { continuedFromExecutionRunId: first.runId }),
        ...(parent && { parent: { namespace, workflowId: parent.run.id, runId: parent.run.runId } }),
        startTime: first?.startTime ?? new Date(now),
        runStartTime: new Date(now),
        taskTimeoutMs: 10000,
        historyLength: 0,
        historySize: 0,
        continueAsNewSuggested: false,
        targetWorkerDeploymentVersionChanged: false,
        unsafe: {
          isReplaying: false,
          isReplayingHistoryEvents: false,
          now: Date.now,
          random: {
            random: Math.random,
            uuid4: () => crypto.randomUUID(),
            fillRandom: (bytes) => {
              return crypto.getRandomValues(bytes);
            },
          },
        },
      },
    };
  }
  get id() {
    return this.options.info.workflowId;
  }
  get runId() {
    return this.options.info.runId;
  }
  get open() {
    return this.status === "RUNNING";
  }
}

// Temporal matches decisions by command kind and identity. Payloads can change across workflow versions.
function decision(c: Command) {
  if (c.scheduleActivity) return ["activity", c.scheduleActivity.activityId, c.scheduleActivity.activityType];
  if (c.startChildWorkflowExecution)
    return ["child", c.startChildWorkflowExecution.workflowId, c.startChildWorkflowExecution.workflowType];
  if (c.signalExternalWorkflowExecution)
    return [
      "signal",
      c.signalExternalWorkflowExecution.signalName,
      c.signalExternalWorkflowExecution.workflowExecution?.workflowId,
    ];
  if (c.setPatchMarker) return ["patch", c.setPatchMarker.patchId];
  return c.variant ?? Object.keys(c)[0];
}

/** One virtual namespace. Queues hold only test activities and sinks. */
export class MemoryTemporal {
  readonly namespace: string;
  readonly client = { workflow: this };
  readonly #queues = new Map<string, Queue>();
  readonly #runs = new Map<string, Run>();
  readonly #latest = new Map<string, Run>();
  readonly #ready = new Set<Run>();
  readonly #creator: Promise<WorkflowCreator>;
  readonly #alarms = new Set<Alarm>();
  readonly #waiting = new Map<string, PromiseWithResolvers<Payload> & { run: Run }>();
  readonly #active = new Set<Activity>();
  readonly #context = new AsyncLocalStorage<Activity>();
  #changed = Promise.withResolvers<void>();
  #notify() {
    this.#changed.resolve();
    this.#changed = Promise.withResolvers<void>();
  }

  #now = Date.UTC(2026, 11, 29);
  #pump: Promise<void> | undefined;
  #dirty = false;
  #error: unknown;

  constructor(
    bundle: { code: string },
    names: readonly string[],
    options: { namespace?: string; reuseV8Context?: boolean } = {},
  ) {
    this.namespace = options.namespace ?? "default";
    this.#creator = createWorkflowVM(bundle, names, options.reuseV8Context);
  }
  worker(options: Queue) {
    const shutdown = () => this.#queues.delete(options.taskQueue);
    this.#queues.set(options.taskQueue, options);
    return {
      shutdown,
      runUntil: async <T>(run: () => Promise<T>) => {
        try {
          return await run();
        } finally {
          shutdown();
        }
      },
    };
  }
  async teardown() {
    await this.idle();
    for (const run of this.#runs.values()) await run.vm?.dispose();
    await (await this.#creator).destroy();
  }
  currentTimeMs() {
    return Promise.resolve(this.#now);
  }
  #event(run: Run, event: Event) {
    const eventId = Long.fromNumber(run.events.length + 1);
    run.events.push({ ...event, eventId, eventTime: msToTs(this.#now) });
    return eventId;
  }
  #alarm(run: Run, ms: number, fire: () => void) {
    const alarm = {
      at: this.#now + ms,
      fire: () => {
        run.alarms.delete(alarm);
        fire();
      },
    };
    run.alarms.add(alarm);
    this.#alarms.add(alarm);
    return () => {
      run.alarms.delete(alarm);
      this.#alarms.delete(alarm);
    };
  }
  #job(run: Run, job: Job) {
    if (!run.open) return;
    run.jobs.push(job);
    this.#ready.add(run);
    this.#wake();
  }
  // Jobs can arrive from inside an activity. Never hold the activation queue open waiting for its answer.
  #wake() {
    this.#notify();
    this.#dirty = true;
    this.#pump ??= Promise.resolve().then(async () => {
      try {
        while (this.#dirty || this.#ready.size) {
          this.#dirty = false;
          while (this.#ready.size) {
            const run = this.#ready.values().next().value;
            if (!run) break;
            this.#ready.delete(run);
            if (run.open) await this.#activate(run, run.jobs.splice(0));
          }
          // A single turn drains activity promises, including signals sent by the activity itself.
          await nextTurn();
        }
      } catch (error) {
        this.#abort(error);
      } finally {
        this.#pump = undefined;
      }
    });
  }
  #abort(error: unknown) {
    this.#error = error;
    for (const waiter of this.#waiting.values()) waiter.reject(error);
    this.#notify();
  }
  async idle() {
    this.#wake();
    while (this.#pump) await this.#pump;
    if (this.#error) throw this.#error;
  }
  // A pending host operation holds time still until it answers, is cancelled, or yields to the clock.
  async #advance(done: () => boolean, limit = Infinity) {
    while (true) {
      await this.idle();
      if (done()) return;
      if (this.#active.size) {
        await this.#changed.promise;
        continue;
      }
      let at = limit;
      for (const alarm of this.#alarms) at = Math.min(at, alarm.at);
      if (!Number.isFinite(at)) throw new Error("No more workflow jobs or timers");
      this.#now = at;
      for (const alarm of this.#alarms)
        if (alarm.at === at) {
          this.#alarms.delete(alarm);
          alarm.fire();
        }
    }
  }
  /** Advance to a test event. Inside a held activity, let the test drive the clock while we wait. */
  async skipUntil<T>(answer: Promise<T>): Promise<T> {
    const caller = this.#context.getStore();
    if (caller) {
      this.#active.delete(caller);
      this.#notify();
      try {
        return await answer;
      } finally {
        if (!caller.abortController.signal.aborted) this.#active.add(caller);
      }
    }
    let done = false;
    const settled = () => {
      done = true;
      this.#notify();
    };
    answer.then(settled, settled);
    await this.#advance(() => done);
    return answer;
  }
  async sleep(ms: string | number) {
    const caller = this.#context.getStore();
    const end = this.#now + msToNumber(ms);
    if (!caller) return this.#advance(() => this.#now >= end, end);
    // Another waiter may advance the same clock. Hold it again as soon as the activity wakes.
    this.#active.delete(caller);
    this.#notify();
    const wake = () => {
      if (!caller.abortController.signal.aborted) this.#active.add(caller);
    };
    this.#alarms.add({ at: end, fire: wake });
    await this.#advance(() => this.#now >= end);
  }
  #start(
    type: string,
    id: string,
    queue: string,
    args: Payload[],
    memo: Record<string, Payload>,
    parent?: Parent,
    previous?: Run,
  ) {
    const run = new Run(type, id, queue, this.#now, this.namespace, parent, previous);
    this.#latest.set(id, run);
    this.#runs.set(run.runId, run);
    if (parent) parent.run.children.set(parent.child.seq ?? 0, run);
    this.#event(run, {
      workflowExecutionStartedEventAttributes: { input: { payloads: args }, memo: { fields: memo } },
    });
    this.#job(run, {
      initializeWorkflow: { workflowId: id, workflowType: type, arguments: args, memo: { fields: memo } },
    });
    return run;
  }
  #create(type: string, options: Start) {
    const { workflowId, taskQueue, args, memo } = options;
    const prior = this.#latest.get(workflowId);
    if (prior && (prior.open || options.workflowIdReusePolicy === "REJECT_DUPLICATE"))
      throw new Error(`Already started ${workflowId}`);
    const run = this.#start(
      type,
      workflowId,
      taskQueue,
      args.map(encode),
      Object.fromEntries(Object.entries(memo ?? {}).map(([k, v]) => [k, encode(v)])),
    );
    if (options.workflowExecutionTimeout) {
      const timeout = msToNumber(options.workflowExecutionTimeout);
      this.#alarm(run, timeout, () => this.#close(run, "TIMED_OUT", { timeoutFailureInfo: { timeoutType: 3 } }));
    }
    return run;
  }
  async start(type: string, options: Start) {
    const run = this.#create(type, options);
    return { ...this.getHandle(run.id, run.runId), firstExecutionRunId: run.runId };
  }
  async signalWithStart(type: string, options: Start & { signal: string; signalArgs: unknown[] }) {
    const existing = this.#latest.get(options.workflowId);
    const run = existing?.open ? existing : this.#create(type, options);
    this.#signal(run, options.signal, options.signalArgs.map(encode));
    return { ...this.getHandle(run.id, run.runId), signaledRunId: run.runId };
  }
  #find(id: string, runId?: string) {
    const run = runId ? this.#runs.get(runId) : this.#latest.get(id);
    if (!run || run.id !== id) throw new Error(`Unknown workflow ${id}`);
    return run;
  }
  #signal(run: Run, signalName: string, input: Payload[]) {
    if (!run.open) throw new Error(`Closed workflow ${run.id}`);
    this.#event(run, { workflowExecutionSignaledEventAttributes: { signalName, input: { payloads: input } } });
    this.#job(run, { signalWorkflow: { signalName, input } });
  }
  getHandle(workflowId: string, runId?: string) {
    const find = () => this.#find(workflowId, runId);
    return {
      workflowId,
      signal: async (name: string, ...args: unknown[]) => {
        this.#signal(find(), name, args.map(encode));
      },
      describe: async () => ({
        status: { name: find().status },
        startTime: find().options.info.startTime,
        closeTime: find().closeTime,
      }),
      fetchHistory: async (): Promise<History> => ({ events: find().events }),
      cancel: async () => this.#job(find(), { cancelWorkflow: {} }),
      terminate: async () => this.#close(find(), "TERMINATED", { terminatedFailureInfo: {} }),
      query: async <T>(queryType: string) => {
        await this.idle();
        const run = find();
        const queryId = crypto.randomUUID();
        run.vm ??= await this.#restore(run);
        const reply = await run.vm.activate({
          runId: run.runId,
          jobs: [{ variant: "queryWorkflow", queryWorkflow: { queryId, queryType, arguments: [], headers: {} } }],
        });
        const answer = reply?.successful?.commands?.[0]?.respondToQuery;
        if (answer?.failed) throw failure.failureToError(answer.failed, payload);
        if (!answer?.succeeded) throw new Error(`Query failed ${JSON.stringify(reply)}`);
        return decode<T>(answer.succeeded.response);
      },
      executeUpdate: async <T, A extends unknown[]>(name: string, { args }: { args: A }) => {
        const run = find();
        if (!run.open) throw new Error(`Closed workflow ${workflowId}`);
        const id = crypto.randomUUID();
        const response = { ...Promise.withResolvers<Payload>(), run };
        this.#waiting.set(id, response);
        this.#job(run, { doUpdate: { id, protocolInstanceId: id, name, input: args.map(encode), runValidator: true } });
        try {
          return decode<T>(await response.promise);
        } finally {
          this.#waiting.delete(id);
        }
      },
      result: async <T>() => {
        let run = find();
        await this.#advance(() => {
          while (run.next) run = run.next;
          return !run.open;
        });
        if (run.failure) {
          throw new WorkflowFailedError(
            `Workflow execution ${run.status.toLowerCase()}`,
            failure.failureToError(run.failure, payload),
            run.status === "FAILED" ? "RETRY_POLICY_NOT_SET" : "NON_RETRYABLE_FAILURE",
          );
        }
        return decode<T>(run.result);
      },
    };
  }
  // Replay feeds recorded replies back to the SDK. It must never dispatch commands or emit sinks again.
  async #restore(run: Run, change?: (input: unknown) => unknown) {
    const vm = await (await this.#creator).createWorkflow(run.options);
    await this.#replayTasks(run, vm, change);
    return vm;
  }
  async #replayTasks(run: Run, vm: Workflow, change?: (input: unknown) => unknown) {
    for (const { activation, commands, usedInternalFlags } of run.tasks) {
      const jobs =
        activation.jobs?.map((job) => {
          const init = job.initializeWorkflow;
          return init && change
            ? { initializeWorkflow: { ...init, arguments: [encode(change(decode(init.arguments?.[0])))] } }
            : job;
        }) ?? [];
      for (const { setPatchMarker: marker } of commands)
        if (marker) jobs.push({ notifyHasPatch: { patchId: marker.patchId ?? null } });
      // Core reads SDK flags from this task's completion before replaying the task.
      const replay = await vm.activate({
        ...activation,
        jobs,
        isReplaying: true,
        availableInternalFlags: usedInternalFlags,
      });
      await vm.getAndResetSinkCalls();
      if (
        replay.failed ||
        JSON.stringify((replay.successful?.commands ?? []).map(decision)) !== JSON.stringify(commands.map(decision))
      )
        throw new Error(`Workflow replay diverged ${JSON.stringify(replay)}`);
    }
  }
  async replayWithBundle(id: string, firstRunId: string, bundle: { code: string }, names: readonly string[]) {
    await this.idle();
    const creator = await createWorkflowVM(bundle, names);
    try {
      for (let run: Run | undefined = this.#find(id, firstRunId); run; run = run.next) {
        const vm = await creator.createWorkflow(run.options);
        try {
          await this.#replayTasks(run, vm);
        } finally {
          await vm.dispose();
        }
      }
    } finally {
      await creator.destroy();
    }
  }
  async replay(id: string, change?: (input: unknown) => unknown) {
    await this.idle();
    const run = this.#find(id);
    await run.vm?.dispose();
    try {
      run.vm = await this.#restore(run, change);
    } catch (error) {
      this.#abort(error);
      throw error;
    }
  }
  async #activate(run: Run, jobs: Job[]) {
    const { namespace } = this;
    const queue = this.#queues.get(run.options.info.taskQueue);
    const activation = { runId: run.runId, timestamp: msToTs(this.#now), historyLength: run.events.length, jobs };
    for (let attempt = 0; ; attempt++) {
      run.vm ??= await this.#restore(run);
      const reply = await run.vm.activate(activation);
      for (const call of await run.vm.getAndResetSinkCalls()) {
        await queue?.sinks?.[call.ifaceName]?.[call.fnName]?.fn(call.workflowInfo, ...call.args);
      }
      if (reply.failed) throw new Error(`Workflow task failed ${JSON.stringify(reply.failed)}`);
      const codecs = queue?.dataConverter?.payloadCodecs;
      if (codecs) {
        try {
          await new WorkflowCodecRunner(codecs, { type: "workflow", namespace, workflowId: run.id }).encodeCompletion(
            reply,
          );
        } catch (error) {
          if (attempt) throw error;
          this.#event(run, { workflowTaskFailedEventAttributes: {} });
          await run.vm.dispose();
          run.vm = await this.#restore(run);
          continue;
        }
      }
      const commands = reply.successful?.commands ?? [];
      const usedInternalFlags = reply.successful?.usedInternalFlags ?? [];
      const priorFlags = run.tasks.at(-1)?.usedInternalFlags ?? [];
      const langUsedFlags = usedInternalFlags.filter((flag) => !priorFlags.includes(flag));
      run.tasks.push({ activation, commands, usedInternalFlags });
      const task = this.#event(run, { workflowTaskCompletedEventAttributes: { sdkMetadata: { langUsedFlags } } });
      for (const command of commands) this.#command(run, command, task);
      if (!run.open) {
        await run.vm.dispose();
        delete run.vm;
      }
      return;
    }
  }
  #command(run: Run, c: Command, workflowTaskCompletedEventId: Long) {
    if (c.scheduleActivity) return this.#schedule(run, c.scheduleActivity, workflowTaskCompletedEventId);
    if (c.requestCancelActivity) return run.activities.get(c.requestCancelActivity.seq ?? 0)?.();
    if (c.startTimer) {
      const { seq = 0, startToFireTimeout = null } = c.startTimer;
      const startedEventId = this.#event(run, {
        timerStartedEventAttributes: { workflowTaskCompletedEventId, startToFireTimeout },
      });
      const id = seq ?? 0;
      const cancel = this.#alarm(run, duration(startToFireTimeout), () => {
        run.timers.delete(id);
        this.#event(run, { timerFiredEventAttributes: { startedEventId } });
        this.#job(run, { fireTimer: { seq } });
      });
      run.timers.set(id, cancel);
    } else if (c.cancelTimer) {
      const seq = c.cancelTimer.seq ?? 0;
      run.timers.get(seq)?.();
      run.timers.delete(seq);
    } else if (c.startChildWorkflowExecution) {
      const child = c.startChildWorkflowExecution;
      const { workflowId, workflowType, seq = 0, input = null } = child;
      if (!workflowId || !workflowType) throw new Error("Missing child id or type");
      this.#event(run, {
        startChildWorkflowExecutionInitiatedEventAttributes: {
          workflowId,
          workflowType: { name: workflowType },
          input: { payloads: input },
        },
      });
      const prior = this.#latest.get(workflowId);
      if (prior && (prior.open || child.workflowIdReusePolicy === 3)) {
        this.#job(run, { resolveChildWorkflowExecutionStart: { seq, failed: { cause: 1, workflowId, workflowType } } });
      } else {
        const childRun = this.#start(
          workflowType,
          workflowId,
          child.taskQueue || run.options.info.taskQueue,
          input ?? [],
          child.memo ?? {},
          { run, child },
        );
        this.#job(run, { resolveChildWorkflowExecutionStart: { seq, succeeded: { runId: childRun.runId } } });
      }
    } else if (c.signalExternalWorkflowExecution) {
      const {
        seq = 0,
        workflowExecution,
        childWorkflowId,
        signalName = null,
        args = null,
      } = c.signalExternalWorkflowExecution;
      const workflowId = childWorkflowId || workflowExecution?.workflowId || "";
      const target = workflowExecution?.runId ? this.#runs.get(workflowExecution.runId) : this.#latest.get(workflowId);
      const initiatedEventId = this.#event(run, {
        signalExternalWorkflowExecutionInitiatedEventAttributes: {
          workflowExecution: { workflowId },
          signalName,
          input: { payloads: args },
        },
      });
      if (target?.open) {
        this.#signal(target, signalName ?? "", args ?? []);
        this.#job(run, { resolveSignalExternalWorkflow: { seq } });
      } else {
        this.#event(run, { signalExternalWorkflowExecutionFailedEventAttributes: { initiatedEventId } });
        this.#job(run, {
          resolveSignalExternalWorkflow: {
            seq,
            failure: {
              message: "Workflow not found",
              applicationFailureInfo: { type: "NotFound", nonRetryable: true },
            },
          },
        });
      }
    } else if (c.cancelChildWorkflowExecution) {
      const target = run.children.get(c.cancelChildWorkflowExecution.childWorkflowSeq ?? 0);
      if (target) this.#job(target, { cancelWorkflow: {} });
    } else if (c.requestCancelExternalWorkflowExecution) {
      const { seq = 0, workflowExecution } = c.requestCancelExternalWorkflowExecution;
      const target = workflowExecution?.runId
        ? this.#runs.get(workflowExecution.runId)
        : this.#latest.get(workflowExecution?.workflowId ?? "");
      if (target?.open) this.#job(target, { cancelWorkflow: {} });
      this.#job(run, {
        resolveRequestCancelExternalWorkflow: {
          seq,
          ...(!target?.open && { failure: { message: "Workflow not found" } }),
        },
      });
    } else if (c.updateResponse) {
      const { protocolInstanceId, completed, rejected } = c.updateResponse;
      const waiting = this.#waiting.get(protocolInstanceId ?? "");
      if (rejected)
        waiting?.reject(
          new WorkflowUpdateFailedError("Workflow Update failed", failure.failureToError(rejected, payload)),
        );
      if (completed) waiting?.resolve(completed);
    } else if (c.setPatchMarker) {
      this.#event(run, { markerRecordedEventAttributes: { markerName: c.setPatchMarker.patchId ?? null } });
    } else if (c.upsertWorkflowSearchAttributes) {
      this.#event(run, {
        upsertWorkflowSearchAttributesEventAttributes: {
          searchAttributes: c.upsertWorkflowSearchAttributes.searchAttributes ?? null,
        },
      });
    } else if (c.completeWorkflowExecution) {
      run.result = c.completeWorkflowExecution.result ?? null;
      this.#event(run, {
        workflowExecutionCompletedEventAttributes: { result: { payloads: run.result ? [run.result] : [] } },
      });
      this.#close(run, "COMPLETED");
    } else if (c.failWorkflowExecution) {
      const cause = c.failWorkflowExecution.failure ?? {};
      this.#event(run, { workflowExecutionFailedEventAttributes: { failure: cause } });
      this.#close(run, "FAILED", cause);
    } else if (c.cancelWorkflowExecution) this.#close(run, "CANCELLED", { canceledFailureInfo: {} });
    else if (c.continueAsNewWorkflowExecution) {
      const next = c.continueAsNewWorkflowExecution;
      const { workflowType, taskQueue } = run.options.info;
      run.next = this.#start(
        next.workflowType || workflowType,
        run.id,
        next.taskQueue || taskQueue,
        next.arguments ?? [],
        next.memo && Object.keys(next.memo).length
          ? next.memo
          : (run.events[0]?.workflowExecutionStartedEventAttributes?.memo?.fields ?? {}),
        run.parent,
        run,
      );
      this.#event(run, {
        workflowExecutionContinuedAsNewEventAttributes: {
          newExecutionRunId: run.next.runId,
          input: { payloads: next.arguments ?? [] },
        },
      });
      this.#close(run, "CONTINUED_AS_NEW");
    } else throw new Error(`Unsupported Temporal command ${c.variant ?? Object.keys(c).join(",")}`);
  }
  #close(run: Run, status: string, cause?: Failure) {
    if (!run.open) return;
    run.status = status;
    run.closeTime = new Date(this.#now);
    if (cause) run.failure = cause;
    for (const waiting of this.#waiting.values())
      if (waiting.run === run) waiting.reject(new Error("Workflow closed during update"));
    for (const activity of this.#active)
      if (activity.info.workflowExecution?.runId === run.runId) this.#active.delete(activity);
    this.#notify();
    for (const alarm of run.alarms) this.#alarms.delete(alarm);
    for (const child of run.children.values()) {
      const policy = child.parent?.child.parentClosePolicy;
      // Core parent close policies are request cancellation (3), abandon (2), and terminate by default.
      if (policy === 3) this.#job(child, { cancelWorkflow: {} });
      else if (policy !== 2) this.#close(child, "TERMINATED", { terminatedFailureInfo: {} });
    }
    if (!run.parent || run.next || !run.parent.run.open) return;
    const {
      run: parent,
      child: { seq = 0, workflowType = null },
    } = run.parent;
    parent.children.delete(seq ?? 0);
    if (!cause)
      this.#event(parent, {
        childWorkflowExecutionCompletedEventAttributes: {
          workflowType: { name: workflowType },
          result: { payloads: run.result ? [run.result] : [] },
        },
      });
    const result = cause
      ? {
          failed: {
            failure: {
              cause,
              childWorkflowExecutionFailureInfo: {
                workflowType: { name: workflowType },
                workflowExecution: { workflowId: run.id, runId: run.runId },
                retryState: 5 as const,
              },
            },
          },
        }
      : { completed: { result: run.result ?? null } };
    this.#job(parent, { resolveChildWorkflowExecution: { seq, result } });
  }
  // One schedule event spans all attempts. Only a terminal failure is delivered to the workflow.
  #schedule(run: Run, a: NonNullable<Command["scheduleActivity"]>, workflowTaskCompletedEventId: Long) {
    const { namespace } = this;
    const {
      activityId,
      activityType,
      taskQueue,
      retryPolicy: retry = null,
      heartbeatTimeout = null,
      startToCloseTimeout = null,
      scheduleToStartTimeout = null,
      scheduleToCloseTimeout = null,
    } = a;
    if (!activityId || !activityType) throw new Error("Missing activity id or type");
    const seq = a.seq ?? 0;
    const queue = taskQueue || run.options.info.taskQueue;
    const scheduledTimestampMs = this.#now;
    const scheduledEventId = this.#event(run, {
      activityTaskScheduledEventAttributes: {
        workflowTaskCompletedEventId,
        activityId,
        activityType: { name: activityType },
        taskQueue: { name: queue },
        input: { payloads: a.arguments ?? [] },
        retryPolicy: retry,
        heartbeatTimeout,
        startToCloseTimeout,
        scheduleToCloseTimeout,
        scheduleToStartTimeout,
      },
    });
    const total = duration(scheduleToCloseTimeout, Infinity);
    const deadline = this.#now + total;
    const start = duration(startToCloseTimeout, total);
    const beat = duration(heartbeatTimeout);
    let attempt = 0;
    // What the last heartbeat said outlives the try, as on the real server.
    let details: unknown;
    let current: Activity | undefined;
    let cancelled = false;
    let clearAttempt = () => {};
    let clearBeat = () => {};
    const finish = (cause: Failure, retryState: number) => {
      const failure = { cause, activityFailureInfo: { activityId, activityType: { name: activityType }, retryState } };
      if (cause.timeoutFailureInfo)
        this.#event(run, { activityTaskTimedOutEventAttributes: { scheduledEventId, failure: cause } });
      else this.#event(run, { activityTaskFailedEventAttributes: { scheduledEventId, failure: cause } });
      run.activities.delete(seq);
      this.#job(run, { resolveActivity: { seq, result: { failed: { failure } } } });
    };
    const fail = (cause: Failure) => {
      clearBeat();
      clearAttempt();
      current = undefined;
      const info = cause.applicationFailureInfo;
      const timeout = cause.timeoutFailureInfo?.timeoutType;
      if (timeout === 2 || timeout === 3) return finish(cause, 3);
      if (cancelled || info?.nonRetryable || retry?.nonRetryableErrorTypes?.includes(info?.type ?? ""))
        return finish(cause, 2);
      if (retry?.maximumAttempts && attempt >= retry.maximumAttempts) return finish(cause, 4);
      const initial = duration(retry?.initialInterval, 1000);
      const delay = duration(
        info?.nextRetryDelay,
        Math.min(
          duration(retry?.maximumInterval, 100 * initial),
          initial * (retry?.backoffCoefficient || 2) ** (attempt - 1),
        ),
      );
      if (this.#now + delay >= deadline) return finish(cause, 3);
      clearAttempt = this.#alarm(run, delay, execute);
    };
    // Temporal TimeoutType order is start-to-close, schedule-to-start, schedule-to-close, heartbeat.
    const timeout = (type: 1 | 2 | 3 | 4) =>
      fail({ message: "Activity timed out", timeoutFailureInfo: { timeoutType: type } });
    const execute = () => {
      attempt++;
      const fn = this.#queues.get(queue)?.activities[activityType];
      const limit = fn ? start : duration(scheduleToStartTimeout, total);
      const remaining = deadline - this.#now;
      clearAttempt = this.#alarm(run, Math.min(remaining, limit), () => timeout(remaining <= limit ? 3 : fn ? 1 : 2));
      if (!fn) return;
      const heartbeat = (said?: unknown) => {
        if (said !== undefined) details = said;
        if (current !== activity || !run.open) return;
        clearBeat();
        if (beat) clearBeat = this.#alarm(run, beat, () => timeout(4));
      };
      const info: ActivityArgs[0] = {
        activityId,
        activityType,
        attempt,
        isLocal: false,
        namespace,
        activityNamespace: namespace,
        workflowNamespace: namespace,
        workflowExecution: { workflowId: run.id, runId: run.runId },
        workflowType: run.options.info.workflowType,
        taskQueue: queue,
        scheduledTimestampMs,
        currentAttemptScheduledTimestampMs: this.#now,
        scheduleToCloseTimeoutMs: total,
        startToCloseTimeoutMs: start,
        ...(beat && { heartbeatTimeoutMs: beat }),
        heartbeatDetails: details,
        inWorkflow: true,
        taskToken: new Uint8Array(),
        base64TaskToken: "",
      };
      const activity = new Activity(
        info,
        fn,
        { payloadConverter: payload, failureConverter: failure, payloadCodecs: [] },
        { type: "activity", namespace, workflowId: run.id, activityId, isLocal: false },
        undefined,
        heartbeat,
        undefined,
        logger,
        noopMetricMeter,
        this.#queues.get(queue)?.interceptors ?? [],
      );
      current = activity;
      heartbeat();
      this.#active.add(activity);
      this.#context
        .run(activity, () => activity.run({ args: (a.arguments ?? []).map((p) => decode(p)), headers: {} }))
        .then((answer) => {
          this.#active.delete(activity);
          this.#notify();
          if (!run.open || activity !== current || answer.willCompleteAsync) return;
          clearBeat();
          clearAttempt();
          if (answer.failed) return fail(answer.failed.failure ?? {});
          if (answer.completed)
            this.#event(run, {
              activityTaskCompletedEventAttributes: {
                scheduledEventId,
                result: { payloads: answer.completed.result ? [answer.completed.result] : [] },
              },
            });
          run.activities.delete(seq);
          this.#job(run, {
            resolveActivity: {
              seq,
              result: { completed: answer.completed ?? null, cancelled: answer.cancelled ?? null },
            },
          });
        })
        .catch((error) => {
          this.#abort(error);
        });
    };
    run.activities.set(seq, () => {
      cancelled = true;
      // ABANDON sends nothing. WAIT_CANCELLATION_COMPLETED leaves the reply to the activity.
      if (a.cancellationType !== 2) {
        this.#event(run, { activityTaskCancelRequestedEventAttributes: { scheduledEventId } });
        current?.cancel("CANCELLED", new ActivityCancellationDetails({ cancelRequested: true }));
      }
      if (a.cancellationType === 1 && current) return;
      if (current) this.#active.delete(current);
      current = undefined;
      clearBeat();
      clearAttempt();
      run.activities.delete(seq);
      this.#job(run, { resolveActivity: { seq, result: { cancelled: { failure: { canceledFailureInfo: {} } } } } });
    });
    execute();
  }
}
