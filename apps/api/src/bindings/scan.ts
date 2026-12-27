import { basename, dirname, isAbsolute } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { parseAccountEmails } from "@acharapakha/factory-features/session/activities/host";
import { EXACT_LIMITS, MIN_VALUE_BYTES, openScanner } from "@acharapakha/factory-platform/scan";
import { StartError, secretsRoot } from "./database.ts";

async function privateText(root: string, name: string, setting: string) {
  const found = await fileSecretStore({ root }).get(name);
  if (!found.ok) throw new StartError(`${setting} is not available`);
  return Buffer.from(found.value.reveal()).toString("latin1");
}

export async function runnerKey(env: NodeJS.ProcessEnv) {
  const setting = "FACTORY_SECRETS_ROOT/runner/key";
  const value = (await privateText(secretsRoot(env), "runner/key", setting)).replace(/\n$/, "");
  if (value.length < MIN_VALUE_BYTES || value.length > EXACT_LIMITS.maxValueBytes)
    throw new StartError(
      `${setting} must hold at least ${MIN_VALUE_BYTES} bytes and at most ${EXACT_LIMITS.maxValueBytes}`,
    );
  if (!/^[!-~]+$/.test(value)) throw new StartError("FACTORY_SECRETS_ROOT/runner/key must hold one plain key");
  return value;
}

export async function accountEmails(file: string, required?: readonly string[]) {
  if (!isAbsolute(file)) throw new StartError("FACTORY_ACCOUNT_FILE must be an absolute path");
  const accounts = parseAccountEmails(
    await privateText(dirname(file), basename(file), "FACTORY_ACCOUNT_FILE"),
    required,
  );
  if (!accounts.ok) throw new StartError(`FACTORY_ACCOUNT_FILE ${accounts.error}`);
  return accounts.value;
}

async function loadChecks(env: NodeJS.ProcessEnv) {
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new StartError(`FACTORY_SCANNER is not available: ${scanner.error.kind}`);
  const key = await runnerKey(env);
  const addresses = await accountEmails(env.FACTORY_ACCOUNT_FILE ?? "");
  return {
    scanner: scanner.value,
    protectedValues: [key, ...addresses.map((asciiCaseInsensitive) => ({ asciiCaseInsensitive }))],
  };
}

export type Checks = Awaited<ReturnType<typeof loadChecks>>;

export async function openChecks(env: NodeJS.ProcessEnv): Promise<Checks | undefined> {
  try {
    return await loadChecks(env);
  } catch (error) {
    if (!(error instanceof StartError)) throw error;
    process.stderr.write(`API input checks unavailable. ${error.message}\n`);
  }
}
