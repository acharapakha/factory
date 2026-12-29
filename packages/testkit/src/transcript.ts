import { inspect } from "node:util";
import { DefaultLogger } from "@temporalio/worker";

const routineInfo = new Set([
  "Worker state changed",
  "Workflow bundle created",
  "No Nexus services registered, not polling for Nexus tasks",
]);
const routineWarnings = new Set([
  "No activities registered, not polling for activity tasks",
  "No workflows registered, not polling for workflow tasks",
  // Tests make activities and workflows fail on purpose, and what they check is how the work goes on.
  "Activity failed",
  "Workflow failed",
  // The newest test server that skips time doesn't advertise this capability, so every worker on it says so.
  "Temporal Server 1.16.0 or newer is required to guarantee that the latest heartbeat details are preserved when an activity fails; the server did not advertise the activity_failure_include_heartbeat capability, so heartbeat details may be lost on failure",
]);

export function transcript(write: (text: string) => void) {
  const lines: string[] = [];
  const logger = new DefaultLogger("INFO", ({ level, message, meta, timestampNanos }) => {
    const at = Number(timestampNanos / 1_000_000n);
    const line = `${new Date(at).toISOString()} [${level}] ${message}${meta === undefined ? "" : ` ${inspect(meta)}`}\n`;
    if ((level === "INFO" && routineInfo.has(message)) || (level === "WARN" && routineWarnings.has(message))) {
      lines.push(line);
    } else {
      write(line);
    }
  });

  return {
    logger,
    finish(failed: boolean) {
      if (failed && lines.length) write(`What Temporal logged:\n${lines.join("")}`);
      lines.length = 0;
    },
  };
}
