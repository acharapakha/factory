import { tmpdir } from "node:os";
import { chatSession, faultsOf, runBounded } from "@acharapakha/factory-platform/host-program";
import type { ProviderConnector } from "@acharapakha/factory-ports/worker-runtime";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { readFrames } from "./frames.ts";
import type { ClaudeHost } from "./index.ts";
import { programReader } from "./program.ts";
import { ADAPTER_VERSION, isSessionId, questionArguments, sessionEnvironment } from "./settings.ts";

const ANSWER_BYTES = 16 * 1024;

/** What the model said, or nothing if the program failed or took too long. It throws only like `readClaudeAccount`. */
export const askClaude = (
  path: string,
  { rules, text }: { readonly rules: string; readonly text: string },
  timeoutMs: number,
  signal: AbortSignal,
  run = runBounded,
): Promise<string | undefined> =>
  faultsOf(RuntimeFault).outward(async () => {
    const env = sessionEnvironment(process.env, tmpdir());
    const command = { path, args: questionArguments(rules), env, cwd: "/", input: text };
    const said = await run(command, timeoutMs, ANSWER_BYTES, signal);
    return said.code === 0 ? said.stdout : undefined;
  });

export const chatClaude =
  (host?: ClaudeHost): NonNullable<ProviderConnector["chat"]> =>
  async (path, { rules, text, model = "haiku", continuation }, timeout, signal) => {
    const program = await programReader(path, timeout, host?.runBriefly)(signal);
    const session = chatSession([program, ADAPTER_VERSION, rules, model], continuation);
    const args = questionArguments(rules, { model, id: session.id });
    const end = await (host?.runBounded ?? runBounded)(
      { path: program.path, args, env: sessionEnvironment(process.env, tmpdir()), cwd: "/", input: text },
      timeout,
      64 * 1024,
      signal,
    );
    const { session_id: id, result, modelUsage } = JSON.parse(end.stdout);
    if (!isSessionId(id)) return;
    const [frame] = readFrames(end.stdout, id);
    if (frame?.kind !== "result") return;
    const meter = { model: Object.keys(modelUsage ?? {})[0] ?? model, usage: frame.usage };
    if (end.code !== 0 || frame.failed || typeof result !== "string" || frame.stopReason === "refusal") return meter;
    return { ...meter, text: result, continuation: session.save(id) };
  };
