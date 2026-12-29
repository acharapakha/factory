import { randomBytes } from "node:crypto";
import { publishTurns, type TurnObservation } from "../src/activities/host/index.ts";
import { type HostQuestions, serveHostQuestions } from "../src/api/index.ts";
import { execution, fixtureHost } from "./host-fixture.ts";
import { Observer } from "./turn-observer.ts";

let cleanups = new AsyncDisposableStack();

export function closeLiveOutputs() {
  const pending = cleanups.move();
  cleanups = new AsyncDisposableStack();
  return pending.disposeAsync();
}

// Pause a stand-in runtime inside a tool call so the test reads the output while the turn is still live.
export async function streamText(store: HostQuestions, messages: string[][], target = execution, provider?: string) {
  const projectId = target.logicalTurn.projectId;
  const key = randomBytes(32).toString("base64url");
  const server = await serveHostQuestions(new Map([[projectId, store]]), key);
  cleanups.defer(() => server.close());
  return textTurn(
    messages,
    target,
    new Observer(undefined, publishTurns({ url: server.url, projectId, key })),
    provider,
  );
}

export function textTurn(messages: string[][], target: typeof execution, worker: Observer, provider?: string) {
  const f = fixtureHost(undefined, target, provider, cleanups);
  const updates: TurnObservation[] = [];
  worker.on("message", (value: TurnObservation | string) => {
    if (typeof value !== "string") updates.push(value);
  });
  cleanups.defer(async () => {
    await worker.terminate();
  });
  f.options.observer = worker;
  const progress: string[] = [];
  f.options.progress = (line) => progress.push(line);
  const finish = Promise.withResolvers<void>();
  f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
    for (const [i, parts] of messages.entries()) {
      for (const text of parts) yield { type: "assistant.text", text };
      const call = { tool: "mcp__factory__record_evidence", callId: `private-call-${i}` };
      yield { type: "tool.requested", ...call };
      if (i === messages.length - 1) await finish.promise;
      yield { type: "tool.completed", ...call, status: "ok" };
    }
    yield { type: "turn.completed", stopReason: "end" };
  };
  async function run() {
    const host = await f.open();
    await host.ready();
    return host.run(target);
  }
  return { ...f, updates, progress, finish: finish.resolve, run };
}
