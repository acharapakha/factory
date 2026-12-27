import { createInterface } from "node:readline";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { isScenario, type Router, startStandIn } from "./server.ts";

const latestTime = Date.parse("9999-12-31T23:54:59.999Z");

const WITHOUT = "--without=";
const REMOVABLE = ["ListInstanceProjects", "RequestProject", "ControlProjectLifecycle"];

export async function run(
  router: Router & { nameOf: (repository: string) => string | undefined },
  args: readonly string[],
) {
  const without = args.filter((arg) => arg.startsWith(WITHOUT)).map((arg) => arg.slice(WITHOUT.length));
  if (!without.every((name) => REMOVABLE.includes(name))) throw new Error("Unknown operation in --without");
  if (without.length && !args.includes("--projects")) throw new Error("--without needs --projects");
  const [scenario = "usual", extra] = args.filter(
    (arg) => arg !== "--no-tracker" && arg !== "--projects" && !arg.startsWith(WITHOUT),
  );
  if (extra !== undefined || !isScenario(scenario)) throw new Error("Expected a scenario and optional --no-tracker");
  let at: number | undefined;
  const now = () => at ?? Date.now();
  const world = await startStandIn(router, {
    scenario,
    now,
    ...(args.includes("--no-tracker") && { queue: () => ({ projectId: "proj-1", asking: false }) }),
    ...(args.includes("--projects") && { projects: { nameOf: router.nameOf, without } }),
  });
  console.log(`API ${world.baseUrl}`);

  const lines = process.send ? undefined : createInterface({ input: process.stdin });
  function stop() {
    lines?.close();
    if (process.connected) process.disconnect?.();
    if (world.server.listening) world.server.close();
  }

  function change(control: unknown) {
    if (typeof control === "string" && isScenario(control)) world.setScenario(control);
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
      else if ("project" in control && world.projects?.set(control.project)) return "changed";
      else if ("additions" in control && typeof control.additions === "string" && control.additions && world.projects)
        world.projects.close(control.additions === "open" ? undefined : control.additions);
      else return "invalid control";
    } else return "invalid control";
    return "changed";
  }
  if (process.send) {
    process.on("message", (control: unknown) => process.send?.(change(control)));
    process.once("disconnect", stop);
  }
  lines?.on("line", (line) => {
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
    console.log(change(control));
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
