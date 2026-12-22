// The fault points production code marks. Inert: `faultPoint` calls a handler only if one was
// installed, and only test composition installs one. This unit reads no environment and holds no
// code that stops a process.

/** Every point production code may name. */
export const FAULT_POINTS = [
  "run-turn.before-journal-completed",
  "run-turn.before-result-returned",
  "commit-turn.before-start",
  "commit-turn.before-commit",
  "commit-turn.after-commit",
  "reserve-turn.before-bind-batch",
  "fence-attempt.before-commit",
  "fence-attempt.before-process-start",
  "successor.before-commit",
  "effect-dispatch.before-started-fact",
  "effect-dispatch.after-started-fact",
] as const;

export type FaultPointName = (typeof FAULT_POINTS)[number];

export type FaultHandler = (name: FaultPointName) => void;

let handler: FaultHandler | undefined;

/** Installs the one handler for this process. Throws if one is already installed. */
export function installFaultHandler(next: FaultHandler): void {
  if (handler !== undefined) throw new Error("a fault handler is already installed in this process");
  handler = next;
}

/** Marks a fault point: calls the installed handler with its name, or does nothing without one. */
export function faultPoint(name: FaultPointName): void {
  handler?.(name);
}
