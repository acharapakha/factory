import { basename, dirname, isAbsolute } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { EXACT_LIMITS, MIN_VALUE_BYTES, openScanner } from "@acharapakha/factory-platform/scan";
import { StartError, secretsRoot } from "./database.ts";

async function protectedValue(root: string, name: string, setting: string) {
  const found = await fileSecretStore({ root }).get(name);
  if (!found.ok) throw new StartError(`${setting} is not available`);
  const value = Buffer.from(found.value.reveal()).toString("latin1").replace(/\n$/, "");
  if (value.length < MIN_VALUE_BYTES || value.length > EXACT_LIMITS.maxValueBytes)
    throw new StartError(
      `${setting} must hold at least ${MIN_VALUE_BYTES} bytes and at most ${EXACT_LIMITS.maxValueBytes}`,
    );
  return value;
}

export async function runnerKey(env: NodeJS.ProcessEnv) {
  const value = await protectedValue(secretsRoot(env), "runner/key", "FACTORY_SECRETS_ROOT/runner/key");
  if (!/^[!-~]+$/.test(value)) throw new StartError("FACTORY_SECRETS_ROOT/runner/key must hold one plain key");
  return value;
}

export async function openChecks(env: NodeJS.ProcessEnv) {
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new StartError(`FACTORY_SCANNER is not available: ${scanner.error.kind}`);
  const file = env.FACTORY_ACCOUNT_FILE ?? "";
  if (!isAbsolute(file)) throw new StartError("FACTORY_ACCOUNT_FILE must be an absolute path");
  const key = await runnerKey(env);
  const address = await protectedValue(dirname(file), basename(file), "FACTORY_ACCOUNT_FILE");
  if (!/^[!-?A-~]+@[!-?A-~]+$/.test(address)) throw new StartError("FACTORY_ACCOUNT_FILE must hold one e-mail address");
  return { scanner: scanner.value, protectedValues: [key, address] };
}

export type Checks = Awaited<ReturnType<typeof openChecks>>;
