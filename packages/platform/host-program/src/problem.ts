// What can go wrong around a program. This package can't know the port, so a connector turns these into its fault.

/** The classes of the worker runtime port. */
export type ErrorClass = "transient" | "auth" | "adapter_incompatible" | "fatal";

/** An error with a class and a fixed code, never what a program printed. */
class Coded extends Error {
  readonly errorClass: ErrorClass;
  readonly reason: string;

  constructor(errorClass: ErrorClass, reason: string) {
    super(reason);
    this.errorClass = errorClass;
    this.reason = reason;
  }
}

/** A failure or a refusal around the program. */
export class HostProblem extends Coded {}

/** All resources the handle can retry are gone. Only the owner can check what escaped it. */
export class Untracked extends HostProblem {}

/** Why the program's output can't be used. */
export class OutputProblem extends Coded {}

/** A process or a folder that stayed. No stop and no time limit may hide it: the owner has to know. */
export const isLeftBehind = (error: unknown): error is HostProblem =>
  error instanceof HostProblem &&
  ["process_left_behind", "run_folder_left_behind", "run_left_behind"].includes(error.reason);

interface Handle<R> {
  interrupt(reason: R): Promise<void>;
  close(): Promise<void>;
}

/** Turns the problems of this package into the faults of a port, and back. `Fault` is the port's error. */
export function faultsOf(Fault: new (errorClass: ErrorClass, reason: string, requiresHostCheck?: boolean) => Coded) {
  const told = (error: unknown) =>
    error instanceof HostProblem ? new Fault(error.errorClass, error.reason, error instanceof Untracked) : error;
  /** Does some work, at once or later. A problem of it is thrown as a fault. */
  const outward = <T>(work: () => T): T => {
    try {
      const result = work();
      if (!(result instanceof Promise)) return result;
      return result.catch((error: unknown) => {
        throw told(error);
      }) as T;
    } catch (error) {
      throw told(error);
    }
  };
  return {
    outward,
    /** Waits for the host. A fault that it throws ends the turn with its own reason. */
    inward: async <T>(work: () => Promise<T>): Promise<T> => {
      try {
        return await work();
      } catch (error) {
        throw error instanceof Fault ? new HostProblem(error.errorClass, error.reason) : error;
      }
    },
    handle: <R, H extends Handle<R>>(own: H & Handle<R>): H => ({
      ...own,
      interrupt: (reason: R) => outward(() => own.interrupt(reason)),
      close: () => outward(() => own.close()),
    }),
  };
}
