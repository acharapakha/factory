// One question to a small model in a single short turn: no tools, no session, no settings of a person or a project.

import { tmpdir } from "node:os";
import { faultsOf, runBounded } from "@acharapakha/factory-platform/host-program";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { questionArguments, sessionEnvironment } from "./settings.ts";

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
