import { EventEmitter } from "node:events";
import { observeTurns, type TurnObservation } from "../src/activities/host/index.ts";

// Deliver observations and acknowledgements in separate microtasks like the host's two message ports.
export class Observer extends EventEmitter {
  private readonly inbox = new EventEmitter();
  private stopped = false;
  constructor(
    mode?: "broken" | "crash" | "pending" | "resume",
    publish?: (update: TurnObservation) => void | Promise<void>,
  ) {
    super();
    observeTurns(
      (update) => {
        if (this.stopped) return;
        this.emit("message", update);
        if (mode === "crash") {
          this.emit("error", new Error("observer crashed"));
          this.terminate();
          return;
        }
        if (mode === "pending") return new Promise<void>(() => {});
        if (mode === "broken") {
          if (!update.rows.length) throw new Error("failed on start");
          if (update.rows[0]?.sequence === 1) return Promise.reject(new Error("first row"));
          this.stopped = true;
          return new Promise<void>(() => {});
        }
        return publish?.(update);
      },
      { on: (_, receive) => this.inbox.on("message", receive), postMessage: (answer) => this.emit("message", answer) },
    );
  }
  postMessage(update: TurnObservation) {
    queueMicrotask(() => this.inbox.emit("message", update));
  }
  terminate() {
    this.stopped = true;
    this.emit("exit", 0);
  }
  unref() {}
}
