import { type Router, startStandIn } from "./server.ts";

export async function run(router: Router, [scenario = "usual", flag]: readonly string[]) {
  let at: number | undefined;
  const world = await startStandIn(router, {
    scenario,
    now: () => at ?? Date.now(),
    ...(flag === "--no-tracker" && { queue: () => ({ projectId: "proj-1", asking: false }) }),
  });
  console.log(`API ${world.baseUrl}`);

  function stop() {
    if (process.connected) process.disconnect?.();
    if (world.server.listening) world.server.close();
  }

  if (process.send) {
    process.on("message", (control: unknown) => {
      if (typeof control === "string") world.setScenario(control);
      else if (control && typeof control === "object") {
        if ("now" in control && typeof control.now === "number") at = control.now;
        else if ("dropReplyFor" in control && typeof control.dropReplyFor === "string")
          world.dropReplyFor(control.dropReplyFor);
      }
      process.send?.("changed");
    });
    process.once("disconnect", stop);
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
