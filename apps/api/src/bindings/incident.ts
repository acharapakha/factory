import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { localConfirmation, localStepUp } from "@acharapakha/factory-connectors/stepup-local";
import { stepUpStore } from "@acharapakha/factory-platform-db";
import { openForOwner } from "./commands.ts";
import { databaseLogin, openDatabase } from "./database.ts";
import { question, type Register } from "./incident-case.ts";
import { ownerLogin } from "./project-operator.ts";
import { createProcessTerminal, loadStepUpCredentials } from "./step-up.ts";

async function incidentStore(env: NodeJS.ProcessEnv) {
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  return {
    close,
    async access(caller: Awaited<ReturnType<typeof ownerLogin>>, projectId: string) {
      const context = await openForOwner(db, caller, projectId);
      if (!context) return undefined;
      const { store, now, monotonicNow } = stepUpStore(context);
      return { store, now, monotonicNow };
    },
  };
}

// Issue and answer in one terminal. No externally supplied challenge, shipping approval or reusable proof.
export async function incidentCommand(
  args: string[],
  env: NodeJS.ProcessEnv,
  {
    terminal: provided,
    open = incidentStore,
  }: { terminal?: ReturnType<typeof createProcessTerminal>; open?: typeof incidentStore } = {},
) {
  const ask = () => {
    const register: Register = JSON.parse(readFileSync(env.FACTORY_INCIDENT_REGISTER ?? "", "utf8"));
    const target = question(register, args);
    if (target.scope !== env.FACTORY_INCIDENT_SCOPE) throw new Error();
    return target;
  };
  const { current, scope, description } = ask();
  const { projectId, detectionId, entryIds } = current;
  const owner = await ownerLogin(env);
  const terminal = provided ?? createProcessTerminal();
  const code = env.FACTORY_APPROVAL_CODE !== "false";
  if (!terminal.isTTY || (owner.channel !== "api" && owner.channel !== "cli")) throw new Error();
  const { access, close } = await open(env);
  try {
    const authorize = async (caller: typeof owner) => {
      const instance = await access(caller, "_instance");
      if (caller.sessionId !== owner.sessionId || !instance || !(await access(caller, projectId))) throw new Error();
      return instance;
    };
    const clock = await authorize(owner);
    // The ledger requires a verified step-up even for the empty set.
    const step = code
      ? localStepUp({
          ...clock,
          seed: (await loadStepUpCredentials(env.FACTORY_SECRETS_ROOT)).seed,
          recoveryHashes: [],
        })
      : localConfirmation(clock);
    const challenge = await step.challenge(randomUUID(), scope, owner.sessionId);
    if (!challenge.ok) throw new Error();
    terminal.write(
      `Project ${projectId}\nDetection ${detectionId}\nEntries ${entryIds.join(", ") || "none"}\n${description}\n`,
    );
    const answer = await terminal.readHidden(code ? "Authenticator code: " : "Type yes to confirm: ", !code);
    await authorize(await ownerLogin(env));
    ask();
    const proof = await step.verify(challenge.value, answer, scope);
    if (!proof.ok || proof.value.method !== (code ? "totp" : "yes")) throw new Error();
    return proof.value;
  } finally {
    await close();
  }
}
