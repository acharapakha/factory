import { parentPort } from "node:worker_threads";
import { observeTurns, publishTurns } from "@acharapakha/factory-features/session/activities/host";

// Only the first message configures the connection. Credentials never travel with a turn.
parentPort?.once("message", (options: Parameters<typeof publishTurns>[0]) => {
  observeTurns(publishTurns(options));
});
