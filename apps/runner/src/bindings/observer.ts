import { parentPort } from "node:worker_threads";
import { observeTurns, publishTurns } from "@acharapakha/factory-features/session/activities/host";

export function startObserver(options: Parameters<typeof publishTurns>[0], port?: Parameters<typeof observeTurns>[1]) {
  observeTurns(publishTurns(options), port);
}

// Only the first message configures the connection. Credentials never travel with a turn.
parentPort?.once("message", startObserver);
