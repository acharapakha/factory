import { basename, dirname, isAbsolute } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { EXACT_LIMITS, MIN_VALUE_BYTES, openScanner } from "@acharapakha/factory-platform/scan";
import type { Secret } from "@acharapakha/factory-ports/secret-store";
import { StartError, secretsRoot } from "./database.ts";

function checkSize(bytes: number, setting: string) {
  if (bytes < MIN_VALUE_BYTES || bytes > EXACT_LIMITS.maxValueBytes)
    throw new StartError(
      `${setting} must hold at least ${MIN_VALUE_BYTES} bytes and at most ${EXACT_LIMITS.maxValueBytes}`,
    );
}

async function protectedValue(root: string, name: string, setting: string) {
  const found = await fileSecretStore({ root }).get(name);
  if (!found.ok) throw new StartError(`${setting} is not available`);
  const value = Buffer.from(found.value.reveal()).toString("latin1").replace(/\n$/, "");
  checkSize(value.length, setting);
  return value;
}

export async function runnerKey(env: NodeJS.ProcessEnv) {
  const value = await protectedValue(secretsRoot(env), "runner/key", "FACTORY_SECRETS_ROOT/runner/key");
  if (!/^[!-~]+$/.test(value)) throw new StartError("FACTORY_SECRETS_ROOT/runner/key must hold one plain key");
  return value;
}

export async function openChecks(env: NodeJS.ProcessEnv, password: Secret) {
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new StartError(`FACTORY_SCANNER is not available: ${scanner.error.kind}`);
  const file = env.FACTORY_ACCOUNT_FILE ?? "";
  if (!isAbsolute(file)) throw new StartError("FACTORY_ACCOUNT_FILE must be an absolute path");
  const key = await runnerKey(env);
  const address = await protectedValue(dirname(file), basename(file), "FACTORY_ACCOUNT_FILE");
  if (!/^[!-?A-~]+@[!-?A-~]+$/.test(address)) throw new StartError("FACTORY_ACCOUNT_FILE must hold one e-mail address");
  const credential = password.revealText();
  checkSize(Buffer.byteLength(credential), "FACTORY_SECRETS_ROOT/postgres/factory_app");
  return { scanner: scanner.value, protectedValues: [key, address, credential] };
}

export type Checks = Awaited<ReturnType<typeof openChecks>>;
