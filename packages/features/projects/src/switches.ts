// The lines of a project file that take effect at each start of the factory.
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

/** The same hostname grammar as the runner and proxy. */
export const isAllowedHost = (name: unknown): name is string =>
  typeof name === "string" &&
  name.length <= 253 &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);
