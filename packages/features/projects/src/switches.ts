// The lines of a project file that say who approves what. Each start of the factory reads them.
import { mapping } from "./project-yaml.ts";

/** Whether a program with its own login may approve what no rule calls critical. Undefined when it isn't true or false. */
export function passthroughOf(input: unknown): boolean | undefined {
  if (!mapping(input)) return undefined;
  const { passthrough = false } = input;
  return typeof passthrough === "boolean" ? passthrough : undefined;
}

/** The paths whose change always waits for the owner. Undefined when the value is no list of patterns. */
export function criticalPathsOf(input: unknown): string[] | undefined {
  if (!mapping(input)) return undefined;
  const { criticalPaths = [] } = input;
  const named = (path: unknown): path is string => typeof path === "string" && path !== "";
  return Array.isArray(criticalPaths) && criticalPaths.every(named) ? criticalPaths : undefined;
}
