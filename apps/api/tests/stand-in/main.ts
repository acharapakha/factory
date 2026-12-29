import { createInterface } from "node:readline";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { isScenario, type Router, standIn } from "./server.ts";

const latestTime = Date.parse("9999-12-31T23:54:59.999Z");

const WITHOUT = "--without=";
const REMOVABLE = ["ListInstanceProjects", "RequestProject", "ControlProjectLifecycle"];

export function launcher(
  router: Pick<Router, "OperationProblem"> & { nameOf: (repository: string) => string | undefined },
  args: readonly string[],
) {
  const projects = args.includes("--projects");
  const without = projects ? args.filter((arg) => arg.startsWith(WITHOUT)).map((arg) => arg.slice(WITHOUT.length)) : [];
  if (!without.every((name) => REMOVABLE.includes(name))) throw new Error("Unknown operation in --without");
  const [scenario = "usual", extra] = args.filter(
    (arg) => arg !== "--no-tracker" && (!projects || (arg !== "--projects" && !arg.startsWith(WITHOUT))),
  );
  if (extra !== undefined || !isScenario(scenario, projects))
    throw new Error("Expected a scenario and optional --no-tracker");
  let at: number | undefined;
  const now = () => at ?? Date.now();
  const world = standIn(router.OperationProblem, {
    scenario,
    now,
    ...(args.includes("--no-tracker") && { queue: () => ({ projectId: "proj-1", asking: false }) }),
    ...(projects && { projects: { nameOf: router.nameOf, without } }),
  });
  function change(control: unknown) {
    if (typeof control === "string" && isScenario(control, projects)) world.setScenario(control);
    else if (control && typeof control === "object" && Object.keys(control).length === 1) {
      if (
        "now" in control &&
        typeof control.now === "number" &&
        Number.isSafeInteger(control.now) &&
        control.now >= 0 &&
        control.now <= latestTime
      )
        at = control.now;
      else if ("dropReplyFor" in control && validateCommandId(control.dropReplyFor))
        world.dropReplyFor(control.dropReplyFor);
      else if ("project" in control && world.projects) return world.projects.set(control.project);
      else if ("additions" in control && typeof control.additions === "string" && control.additions && world.projects)
        world.projects.close(control.additions === "open" ? undefined : control.additions);
      else return "invalid control";
    } else return "invalid control";
    return "changed";
  }

  function lineControl(line: string) {
    const [verb, value, extra, code, ...rest] = line.trim().split(/\s+/);
    let control: unknown;
    if (verb === "project" && !rest.length)
      control = { project: { name: value, state: extra, ...(code && { problem: { step: "checking", code } }) } };
    if (value !== undefined && extra === undefined) {
      if (verb === "scenario") control = value;
      if (verb === "drop") control = { dropReplyFor: value };
      if (verb === "additions") control = { additions: value };
      if ((verb === "now" || verb === "advance") && /^\d+$/.test(value))
        control = { now: Number(value) + (verb === "advance" ? now() : 0) };
    }
    return change(control);
  }
  return { ...world, change, lineControl };
}

export async function run(
  router: Router & { nameOf: (repository: string) => string | undefined },
  args: readonly string[],
) {
  const { options, bindings, change, lineControl } = launcher(router, args);
  const server = await router.startHttp(options, bindings);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a loopback listener");
  console.log(`API http://127.0.0.1:${address.port}`);

  const lines = process.send ? undefined : createInterface({ input: process.stdin });
  function stop() {
    lines?.close();
    if (process.connected) process.disconnect?.();
    if (server.listening) server.close();
  }
  if (process.send) {
    process.on("message", (control: unknown) => process.send?.(change(control)));
    process.once("disconnect", stop);
  }
  lines?.on("line", (line) => console.log(lineControl(line)));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
