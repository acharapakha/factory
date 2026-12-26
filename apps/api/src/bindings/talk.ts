import { validateItemId, validateSubmitSteer } from "@acharapakha/factory-contracts";
import { openScanner, type Scanner, scanExact } from "@acharapakha/factory-platform/scan";
import { postRemark, writerTalk } from "@acharapakha/factory-platform-db";
import type { Secret } from "@acharapakha/factory-ports/secret-store";
import { commandRequest, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, OperationProblem } from "./http.ts";
import { protectedValues } from "./mcp.ts";

export function remarkCheck(env: NodeJS.ProcessEnv, password: Secret) {
  return async (text: string) => {
    const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
    return scanner.ok && cleanRemark(text, scanner.value, [password.revealText(), ...(await protectedValues(env))]);
  };
}

export async function cleanRemark(text: string, scanner: Scanner, values: readonly string[]) {
  const bytes = Buffer.from([text, JSON.stringify(text)].join("\n"));
  const exact = scanExact(bytes, values);
  if (!exact.ok || exact.value.length) return false;
  const patterns = await scanner.scan(bytes);
  return patterns.ok && patterns.value.length === 0;
}

export function talkBindings(
  db: Repositories,
  build: string,
  clean: (text: string) => Promise<boolean>,
): readonly Binding[] {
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
          !payload.text.isWellFormed() ||
          !(await clean(payload.text).catch(() => false))
        )
          throw new OperationProblem("invalid_request");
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
