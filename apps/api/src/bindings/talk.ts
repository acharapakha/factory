import { validateItemId, validateSubmitSteer } from "@acharapakha/factory-contracts";
import { openScanner, type Scanner, scanExact } from "@acharapakha/factory-platform/scan";
import { postRemark, writerTalk } from "@acharapakha/factory-platform-db";
import type { Secret } from "@acharapakha/factory-ports/secret-store";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import { protectedValues } from "./mcp.ts";

interface Checks {
  scanner: Scanner;
  values: readonly string[];
}

export async function remarkCheck(env: NodeJS.ProcessEnv, password: Secret): Promise<Checks> {
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
  return { scanner: scanner.value, values: [password.revealText(), ...(await protectedValues(env))] };
}

export function talkBindings(db: Repositories, build: string, open: () => Promise<Checks>): readonly Binding[] {
  let ready: Promise<Checks> | undefined;
  async function clean(text: string) {
    ready ??= open().catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    const { scanner, values } = await ready;
    const bytes = Buffer.from([text, JSON.stringify(text)].join("\n"));
    const exact = scanExact(bytes, values);
    if (!exact.ok) return;
    if (exact.value.length) return false;
    const patterns = await scanner.scan(bytes);
    return patterns.ok ? patterns.value.length === 0 : undefined;
  }
  return [
    [
      "GetWriterTalk",
      async (caller, _input, { projectId, id }) => {
        if (!caller.verifiedOwnerChannel || !validateItemId(id)) return;
        const context = await openForOwner(db, caller, projectId);
        return context && writerTalk(context, id);
      },
    ],
    [
      "SubmitSteer",
      async (caller, input, { projectId, id }) => {
        if (!caller.verifiedOwnerChannel || !validateItemId(id)) return;
        const context = await openForOwner(db, caller, projectId);
        if (!context) return;
        const command = readCommand(input);
        const { payload } = command;
        if (
          !validateSubmitSteer(payload) ||
          payload.variant !== "direct" ||
          payload.target.variant !== "run" ||
          payload.supersedes !== undefined ||
          !payload.text.trim() ||
          payload.text.includes("\0") ||
          !payload.text.isWellFormed()
        )
          throw new OperationProblem("invalid_request");
        // Replace this and the HTTP bearer scan with the shared command check after authorization.
        const safe = await clean(payload.text).catch(() => undefined);
        if (safe === undefined) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
        if (!safe) throw new OperationProblem("invalid_request");
        return storeCommand(
          postRemark(
            context,
            commandRequest("SubmitSteer", id, command, { ...payload, target: { ...payload.target } }, build),
          ),
        );
      },
    ],
  ];
}
