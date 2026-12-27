import type { Fence } from "@acharapakha/factory-contracts";
import { createProgressWatch, hasProgressWarning, observeProgress } from "@acharapakha/factory-domain/runs";
import type { RuntimeEvent } from "@acharapakha/factory-ports/worker-runtime";
import type { SessionHostOptions, Values } from "./bindings.ts";

/** Thinking, compaction and provider retries can look silent. Only report what the runtime lets us see. */
export function watchProgress(host: SessionHostOptions, { runId, generation }: Fence) {
  let watch = createProgressWatch(performance.now());
  function say(message: string) {
    try {
      host.progress(`Run ${runId} (generation ${generation}) ${message}.`);
    } catch {
      // A diagnostic must never interrupt the turn or its cleanup.
    }
  }
  function update(event: Parameters<typeof observeProgress>[1]) {
    const result = observeProgress(watch, event, performance.now());
    watch = result.watch;
    const { notice } = result;
    switch (notice?.kind) {
      case "silent":
        say(`may be stuck. No text or tool activity for ${Math.floor(notice.elapsedMs / 60_000)} minutes`);
        break;
      case "failing":
        say(`may be stuck. The same tool failed ${notice.count} times in a row`);
        break;
      case "resumed":
        say("has text or tool activity again");
        break;
      case "recovered":
        say("is no longer repeating the same tool failure");
        break;
    }
  }
  const timer = setInterval(() => update({ type: "tick" }), 30_000).unref();
  let ended = false;
  function end(message: "finished" | "reached the provider limit" | "failed" | "was interrupted") {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    if (hasProgressWarning(watch)) say(message);
  }
  function observe(event: RuntimeEvent<Values>) {
    if (ended) return;
    switch (event.type) {
      case "assistant.text":
      case "tool.requested":
      case "tool.completed":
        update(event);
        break;
      case "turn.completed":
        end("finished");
        break;
      case "turn.limit":
        end("reached the provider limit");
        break;
      case "error":
        end("failed");
        break;
    }
  }
  return { observe, end };
}
