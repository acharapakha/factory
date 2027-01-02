import { localConfirmation, localStepUp } from "@acharapakha/factory-connectors/stepup-local";
import {
  confirmProjectChange,
  offerProjectChange,
  type ProjectChange,
} from "@acharapakha/factory-features/projects/api";
import { isOwner, type openRepositories, stepUpStore } from "@acharapakha/factory-platform-db";
import { type Env, SetupProblem, setting } from "./project-operator.ts";
import { createProcessTerminal, loadStepUpCredentials, StepUpSetupError, stepUpError } from "./step-up.ts";

const refusals = {
  not_owner: "Only the owner of the installation and the project can make this change.",
  invalid_change: "The project change is invalid or out of date. Check the project and try again.",
  invalid_input: "Enter the six digits from your authenticator.",
  invalid_code: "That code is incorrect or has already been used. Try again with a fresh code.",
  challenge_closed: "This confirmation is closed. Review the change again.",
  challenge_expired: "This confirmation expired after five minutes. Review the change again.",
  locked: "Too many incorrect codes. Authenticator checks are locked for up to 15 minutes.",
  unavailable: "Could not verify the confirmation. Check the database and try again.",
};

type Repositories = Pick<ReturnType<typeof openRepositories>, "resolveScope">;
type Host = Parameters<typeof confirmProjectChange>[1];

/** Who owns the change and where its challenges are. `seed` is there only for a project that asks for a code. */
export function confirmationHost(
  repositories: Repositories,
  seed?: () => Promise<Uint8Array>,
): Pick<Host, "ownerScope" | "stepUp"> {
  return {
    async ownerScope(principal, ref) {
      const scope = await repositories.resolveScope(principal, ref);
      return scope.ok && isOwner(scope.value) ? scope.value : undefined;
    },
    async stepUp(owner) {
      const { waiting, ...clock } = stepUpStore(owner);
      // The store exposes the sample only during the connector's transaction.
      let sample = Number.NaN;
      const options = {
        ...clock,
        now() {
          sample = clock.now();
          return sample;
        },
      };
      const connector = seed
        ? localStepUp({ ...options, seed: await seed(), recoveryHashes: [] })
        : localConfirmation(options);
      return { ...connector, waiting, sampledAt: () => sample };
    },
  };
}

export async function proveProjectChange(
  change: ProjectChange,
  repositories: Repositories,
  env: Env,
  {
    approvalCode,
    yes,
    challengeId,
  }: { approvalCode: boolean; yes: string | undefined; challengeId?: string | undefined },
  terminal = createProcessTerminal(),
) {
  const seed = async () => (await loadStepUpCredentials(setting(env, "FACTORY_SECRETS_ROOT"))).seed;
  const host = confirmationHost(repositories, approvalCode ? seed : undefined);
  const place = change.operation === "run_place";
  const again = place ? `--command-id ${change.commandId} --yes <digest>` : "--yes <digest>";
  try {
    // The five minutes start when the words are shown, so the later answer needs the challenge of this call.
    if (place && !approvalCode && !terminal.isTTY && yes === undefined) {
      const offered = await offerProjectChange(change, host);
      if (!offered.ok) throw new SetupProblem(refusals[offered.error]);
    }
    const result = await confirmProjectChange(change, {
      approvalCode,
      challengeId,
      ...host,
      review(preview, digest) {
        if (terminal.isTTY && yes === undefined) return;
        terminal.write(`${preview}\nDigest: ${digest}\n`);
        if (approvalCode)
          throw new SetupProblem("Enter the authenticator code in an interactive terminal without --yes.");
        if (yes === undefined) throw new SetupProblem(`Review the change and repeat with ${again}.`);
        if (yes !== digest)
          throw new SetupProblem(
            `The digest differs. Review the current change${place ? " by repeating the command without --yes" : ""}.`,
          );
        return "yes";
      },
      async readAnswer(preview) {
        terminal.write(preview);
        return approvalCode
          ? terminal.readHidden("Authenticator code (hidden): ")
          : terminal.readHidden("Type yes to confirm: ", true);
      },
    });
    if (!result.ok && !approvalCode && result.error === "invalid_input")
      throw new SetupProblem("Project change cancelled.");
    if (!result.ok) throw new SetupProblem(refusals[result.error]);
    return result.value;
  } catch (error) {
    if (error instanceof SetupProblem) throw error;
    if (error instanceof StepUpSetupError) {
      if (error.code === "not_enrolled") throw new SetupProblem("Set up an authenticator first with stepup enroll.");
      if (error.code === "cancelled") throw new SetupProblem("Project change cancelled.");
      throw new SetupProblem(stepUpError(error));
    }
    throw new SetupProblem(refusals.unavailable);
  }
}
