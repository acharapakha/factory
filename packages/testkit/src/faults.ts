// Named fault points for crash fixtures. Production code calls `faultPoint(name)` at each point;
// it does nothing unless the process armed that point at start with FACTORY_FAULTS, which only
// a process running with NODE_ENV=test may do.

/** Every point production code may name. A crash fixture arms one by setting FACTORY_FAULTS to it. */
export const FAULT_POINTS = [
  // The runner, before it writes the journal entry `completed`.
  "run-turn.before-journal-completed",
  // The runner, after the journal entry is `completed`, before `runTurn` returns.
  "run-turn.before-result-returned",
  // After `runTurn` returned, before `commitTurn` starts.
  "commit-turn.before-start",
  // Inside the checkpoint transaction, after the fence check, before COMMIT.
  "commit-turn.before-commit",
  // After the checkpoint COMMIT, before the activity completion is recorded.
  "commit-turn.after-commit",
  // Between `reserveTurn` and binding the batch.
  "reserve-turn.before-bind-batch",
  // Inside the fence bump's transaction, before COMMIT (where a race with a checkpoint is paused).
  "fence-attempt.before-commit",
  // After the fence bump commits, before the run's process starts.
  "fence-attempt.before-process-start",
  // Inside the successor-creation transaction, before COMMIT.
  "successor.before-commit",
  // In `effect.dispatch`, before the `dispatch.started` fact.
  "effect-dispatch.before-started-fact",
  // In `effect.dispatch`, after the `dispatch.started` fact, before the connector call.
  "effect-dispatch.after-started-fact",
] as const;

export type FaultPointName = (typeof FAULT_POINTS)[number];

/** The only NODE_ENV under which a fault may be armed. Anything else, unset included, refuses. */
const ARMABLE_ENV = "test";

export interface StartFaultsOptions {
  /** What a triggered point does. Default: kill this process with SIGKILL. */
  readonly onTrigger?: (name: FaultPointName) => void;
}

interface Armed {
  readonly name: FaultPointName;
  readonly onTrigger: (name: FaultPointName) => void;
}

let armed: Armed | undefined;

const killNow = (): void => {
  process.kill(process.pid, "SIGKILL");
};

const REGISTERED: ReadonlySet<string> = new Set(FAULT_POINTS);
const isFaultPoint = (value: string): value is FaultPointName => REGISTERED.has(value);

/**
 * Reads FACTORY_FAULTS once, at process start, and arms the point it names. Unset, nothing is
 * armed. Set, it throws unless NODE_ENV is exactly `test` and the value is one registered point.
 * Each call replaces the previous one's state.
 */
export function startFaults(options: StartFaultsOptions = {}): void {
  armed = undefined;
  const value = process.env.FACTORY_FAULTS;
  if (value === undefined) return;
  const nodeEnv = process.env.NODE_ENV;
  if (nodeEnv !== ARMABLE_ENV)
    throw new Error(
      `FACTORY_FAULTS is set but NODE_ENV is ${nodeEnv === undefined ? "unset" : JSON.stringify(nodeEnv)}: ` +
        `fault injection runs only with NODE_ENV=${ARMABLE_ENV}. Unset FACTORY_FAULTS.`,
    );
  if (!isFaultPoint(value))
    throw new Error(
      `FACTORY_FAULTS=${JSON.stringify(value)} names no registered fault point. ` +
        `Set it to one of: ${FAULT_POINTS.join(", ")}.`,
    );
  armed = { name: value, onTrigger: options.onTrigger ?? killNow };
}

/**
 * Marks a fault point. Triggers once, the first time it is reached, if start armed this point and
 * NODE_ENV is still `test`; otherwise does nothing.
 */
export function faultPoint(name: FaultPointName): void {
  if (armed === undefined || armed.name !== name) return;
  if (process.env.NODE_ENV !== ARMABLE_ENV) return;
  const { onTrigger } = armed;
  armed = undefined;
  onTrigger(name);
}
