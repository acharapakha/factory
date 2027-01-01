import { tmpdir } from "node:os";
import {
  chatSession,
  faultsOf,
  HostProblem,
  isFields,
  isLeftBehind,
  OutputProblem,
  runBounded,
} from "@acharapakha/factory-platform/host-program";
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
  { rules, text, onFailure }: Parameters<NonNullable<ProviderConnector["ask"]>>[1],
  timeoutMs: number,
  signal: AbortSignal,
  run = runBounded,
): Promise<string | undefined> =>
  faultsOf(RuntimeFault).outward(async () => {
    const env = sessionEnvironment(process.env, tmpdir());
    const command = { path, args: questionArguments(rules), env, cwd: "/", input: text };
    try {
      const said = await run(command, timeoutMs, ANSWER_BYTES, signal);
      if (said.stopped || said.code !== 0 || !said.stdout.trim()) {
        onFailure?.(said.stopped ?? (said.code !== 0 ? "program_exit" : "no_answer"));
        return undefined;
      }
      return said.stdout;
    } catch (error) {
      onFailure?.(
        isLeftBehind(error) ? "cleanup_failed" : error instanceof HostProblem ? error.errorClass : "unexpected",
      );
      throw error;
    }
  });

export const chatClaude =
  (host?: ClaudeHost): NonNullable<ProviderConnector["chat"]> =>
  async (path, { rules, text, model = "haiku", continuation, onFailure }, timeout, signal) => {
    try {
      const program = await programReader(path, timeout, host?.runBriefly)(signal);
      const session = chatSession([program, ADAPTER_VERSION, rules, model], continuation);
      const args = questionArguments(rules, { model, id: session.id });
      const end = await (host?.runBounded ?? runBounded)(
        { path: program.path, args, env: sessionEnvironment(process.env, tmpdir()), cwd: "/", input: text },
        timeout,
        64 * 1024,
        signal,
      );
      if (end.stopped || (end.code !== 0 && !end.stdout.trim())) {
        onFailure?.(end.stopped ?? "program_exit");
        return;
      }
      const parsed: unknown = JSON.parse(end.stdout);
      if (!isFields(parsed) || !isSessionId(parsed.session_id)) {
        onFailure?.(end.code !== 0 ? "program_exit" : "invalid_answer");
        return;
      }
      const { session_id: id, result, modelUsage } = parsed;
      const [frame] = readFrames(end.stdout, id);
      if (frame?.kind !== "result") {
        onFailure?.("invalid_answer");
        return;
      }
      const meter = { model: Object.keys(modelUsage ?? {})[0] ?? model, usage: frame.usage };
      if (end.code !== 0 || frame.failed || frame.stopReason === "refusal") {
        onFailure?.(frame.failed || frame.stopReason === "refusal" ? "provider_error" : "program_exit");
        return meter;
      }
      if (typeof result !== "string" || !result.trim()) {
        onFailure?.("no_answer");
        return meter;
      }
      return { ...meter, text: result, continuation: session.save(id) };
    } catch (error) {
      if (isLeftBehind(error)) {
        onFailure?.("cleanup_failed");
        throw error;
      }
      onFailure?.(
        error instanceof SyntaxError
          ? "invalid_answer"
          : error instanceof HostProblem || error instanceof OutputProblem
            ? error.errorClass
            : "unexpected",
      );
      return undefined;
    }
  };
