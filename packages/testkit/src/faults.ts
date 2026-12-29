// Arms one fault point for a crash fixture. Test composition calls `startFaults` once, at process
// start; it reads FACTORY_FAULTS and NODE_ENV and installs a handler into the inert hook that
// production code calls. This unit is dev-only, so production artifacts never contain it.
import { FAULT_POINTS, type FaultPointName, installFaultHandler } from "@acharapakha/factory-platform/fault-hook";

/** The only NODE_ENV under which a fault may be armed. Anything else, unset included, refuses. */
const ARMABLE_ENV = "test";

export interface StartFaultsOptions {
  /** What the armed point does when reached. Default: kill this process with SIGKILL. */
  readonly onTrigger?: (name: FaultPointName) => void;
}

const REGISTERED: ReadonlySet<string> = new Set(FAULT_POINTS);
const isFaultPoint = (value: string): value is FaultPointName => REGISTERED.has(value);

/**
 * Reads FACTORY_FAULTS once per process. Unset, nothing is armed. Set, it throws unless NODE_ENV
 * is exactly `test` and the value is exactly one registered name; then it arms that point. A
 * second call throws, whatever the first one did.
 */
export const startFaults = faultStarter(process.env, installFaultHandler);

export function faultStarter(
  env: NodeJS.ProcessEnv,
  install: typeof installFaultHandler,
  target: Pick<NodeJS.Process, "pid" | "kill"> = process,
) {
  let started = false;
  return (options: StartFaultsOptions = {}): void => {
    if (started) throw new Error("startFaults runs once per process; it has already run");
    started = true;
    const value = env.FACTORY_FAULTS;
    if (value === undefined) return;
    const nodeEnv = env.NODE_ENV;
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
    const onTrigger = options.onTrigger ?? (() => target.kill(target.pid, "SIGKILL"));
    let armed = true;
    install((name) => {
      if (!armed) return;
      // Reached outside test: disarm for good, so a later switch back to test cannot revive it.
      if (env.NODE_ENV !== ARMABLE_ENV) armed = false;
      else if (name === value) {
        armed = false;
        onTrigger(name);
      }
    });
  };
}
