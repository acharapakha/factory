// The lines of a project file that take effect at each start of the factory.
import { mapping } from "./project-yaml.ts";

/** Whether a program with its own login may approve what leaves the owner nothing to decide. Undefined when it isn't true or false. */
export function passthroughOf(input: unknown): boolean | undefined {
  if (!mapping(input)) return undefined;
  const { passthrough = false } = input;
  return typeof passthrough === "boolean" ? passthrough : undefined;
}

/** Whether a review may approve when the owner has no decision left. Undefined when it isn't true or false. */
export function reviewApprovalOf(input: unknown): boolean | undefined {
  if (!mapping(input)) return undefined;
  const { reviewApproval = input.approvalCode === false } = input;
  return typeof reviewApproval === "boolean" ? reviewApproval : undefined;
}

/** Whether the agent that writes a change may split it among helpers. Undefined when it isn't true or false. */
export function helpersOf(input: unknown): boolean | undefined {
  if (!mapping(input)) return undefined;
  const { helpers = false } = input;
  return typeof helpers === "boolean" ? helpers : undefined;
}

/** The paths whose change is critical, whoever approves it. Undefined when the value is no list of patterns. */
export function criticalPathsOf(input: unknown): string[] | undefined {
  if (!mapping(input)) return undefined;
  const { criticalPaths = [] } = input;
  const named = (path: unknown): path is string => typeof path === "string" && path !== "";
  return Array.isArray(criticalPaths) && criticalPaths.every(named) ? criticalPaths : undefined;
}

/** The same list as a program gets it in FACTORY_CRITICAL_PATHS. Throws when it is no list, so nothing starts without it. */
export function criticalPathsIn(setting = "[]"): readonly string[] {
  let criticalPaths: unknown;
  try {
    criticalPaths = JSON.parse(setting);
  } catch {
    // Refused below, like every other wrong value.
  }
  const paths = criticalPaths === undefined ? undefined : criticalPathsOf({ criticalPaths });
  if (!paths) throw new Error("FACTORY_CRITICAL_PATHS must be a JSON list of paths");
  return paths;
}

export function internetOf({ internet = "listed" }: Record<string, unknown>): "open" | "listed" | undefined {
  return internet === "open" || internet === "listed" ? internet : undefined;
}

/** The owner may grant a named npm HTTPS endpoint and a separate credential reference. */
export function npmRegistryOf(value: unknown) {
  if (!mapping(value) || Object.keys(value).length !== 3) return;
  const { url, credential, privateNetwork } = value;
  const host =
    typeof url === "string" && /^https:\/\/([a-z0-9.-]+)(?:\/(?:[a-zA-Z0-9_~-][a-zA-Z0-9._~-]*\/)*)?$/.exec(url)?.[1];
  if (
    typeof url !== "string" ||
    !isAllowedHost(host) ||
    host === "npm.proxy.invalid" ||
    typeof credential !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(credential) ||
    typeof privateNetwork !== "boolean"
  )
    return;
  return { url: url.endsWith("/") ? url : `${url}/`, credential, privateNetwork };
}

/** The same hostname grammar as the runner and proxy. */
export const isAllowedHost = (name: unknown): name is string =>
  typeof name === "string" &&
  name.length <= 253 &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);
