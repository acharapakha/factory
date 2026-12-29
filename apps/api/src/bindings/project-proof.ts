import { localConfirmation, localStepUp } from "@acharapakha/factory-connectors/stepup-local";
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
  unavailable: "Could not verify the confirmation. Check the database and try again.",
};

export async function proveProjectChange(
  change: ProjectChange,
  repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">,
  env: Env,
  { approvalCode, yes }: { approvalCode: boolean; yes: string | undefined },
  terminal = createProcessTerminal(),
) {
  try {
    const result = await confirmProjectChange(change, {
      approvalCode,
      async ownerScope(principal, ref) {
        const scope = await repositories.resolveScope(principal, ref);
        return scope.ok && isOwner(scope.value) ? scope.value : undefined;
      },
      review(preview, digest) {
        if (terminal.isTTY && yes === undefined) return;
        terminal.write(`${preview}\nDigest: ${digest}\n`);
        if (approvalCode)
          throw new SetupProblem("Enter the authenticator code in an interactive terminal without --yes.");
        if (yes === undefined) throw new SetupProblem("Review the change and repeat with --yes <digest>.");
        if (yes !== digest) throw new SetupProblem("The digest differs. Review the current change.");
        return "yes";
      },
      async stepUp(owner) {
        const clock = stepUpStore(owner);
        // The store exposes the sample only during the connector's transaction.
        let sample = Number.NaN;
        const options = {
          ...clock,
          now() {
            sample = clock.now();
            return sample;
          },
        };
        const connector = approvalCode
          ? localStepUp({
              ...options,
              seed: (await loadStepUpCredentials(setting(env, "FACTORY_SECRETS_ROOT"))).seed,
              recoveryHashes: [],
            })
          : localConfirmation(options);
        return { ...connector, sampledAt: () => sample };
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
