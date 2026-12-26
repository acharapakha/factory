import { createInterface } from "node:readline";
import { validateCommandId } from "@acharapakha/factory-contracts";
import { isScenario, type Router, startStandIn } from "./server.ts";

const latestTime = Date.parse("9999-12-31T23:54:59.999Z");

export async function run(router: Router, args: readonly string[]) {
  const [scenario = "usual", extra] = args.filter((arg) => arg !== "--no-tracker");
  if (extra !== undefined || !isScenario(scenario)) throw new Error("Expected a scenario and optional --no-tracker");
  let at: number | undefined;
  const now = () => at ?? Date.now();
  const world = await startStandIn(router, {
    scenario,
    now,
    ...(args.includes("--no-tracker") && { queue: () => ({ projectId: "proj-1", asking: false }) }),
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
      else return "invalid control";
    } else return "invalid control";
    return "changed";
  }
  if (process.send) {
    process.on("message", (control: unknown) => process.send?.(change(control)));
    process.once("disconnect", stop);
  }
  lines?.on("line", (line) => {
    const [verb, value, extra] = line.trim().split(/\s+/);
    let control: unknown;
    if (value !== undefined && extra === undefined) {
      if (verb === "scenario") control = value;
      if (verb === "drop") control = { dropReplyFor: value };
      if ((verb === "now" || verb === "advance") && /^\d+$/.test(value))
        control = { now: Number(value) + (verb === "advance" ? now() : 0) };
    }
    console.log(change(control));
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
