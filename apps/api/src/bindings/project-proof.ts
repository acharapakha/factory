import { localStepUp } from "@acharapakha/factory-connectors/stepup-local";
import { confirmProjectChange, type ProjectChange } from "@acharapakha/factory-features/projects/api";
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
  unavailable: "Could not check the authenticator. Check the database and try again.",
};

export async function proveProjectChange(
  change: ProjectChange,
  repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">,
  env: Env,
  terminal = createProcessTerminal(),
) {
  if (!terminal.isTTY) throw new SetupProblem("Confirm the project change in an interactive terminal.");
  try {
    const result = await confirmProjectChange(change, {
      async ownerScope(principal, ref) {
        const scope = await repositories.resolveScope(principal, ref);
        return scope.ok && isOwner(scope.value) ? scope.value : undefined;
      },
      async stepUp(owner) {
        const { seed } = await loadStepUpCredentials(setting(env, "FACTORY_SECRETS_ROOT"));
        const clock = stepUpStore(owner);
        // The store exposes the sample only during the connector's transaction.
        let sample = Number.NaN;
        const connector = localStepUp({
          ...clock,
          seed,
          recoveryHashes: [],
          now() {
            sample = clock.now();
            return sample;
          },
        });
        return { ...connector, sampledAt: () => sample };
      },
      readCode(preview) {
        terminal.write(preview);
        return terminal.readHidden("Authenticator code (hidden): ");
      },
    });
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
