import { lifecycleChange } from "@acharapakha/factory-features/projects/api";
import { openRepositories } from "@acharapakha/factory-platform-db";
import { commandRequest, openForOwner } from "./commands.ts";
import { type Env, openProjectDatabase, ownerLogin, SetupProblem } from "./project-operator.ts";
import { readControl } from "./project-requests.ts";

/** Only the launcher's operator has the directory login. The requesting device supplies the receipt channel. */
export async function controlProject(file: string, setupDigest: string, env: Env) {
  const input = readControl(file);
  const owner = await ownerLogin(env);
  if (
    !input ||
    input.instanceId !== owner.actor.instanceId ||
    !owner.verifiedOwnerChannel ||
    input.bootId !== env.FACTORY_BOOT_ID ||
    input.projectId !== env.FACTORY_PROJECTS
  )
    throw new SetupProblem("Invalid project command.");
  const { projectId, channel, commandId, expectedRevision, variant } = input;
  await using closing = new AsyncDisposableStack();
  const { directory, service } = await openProjectDatabase(env, closing);
  const db = openRepositories(service);
  closing.defer(() => db.close());
  const context = await openForOwner(db, { ...owner, channel }, projectId);
  if (!context) throw new SetupProblem("The owner cannot open this project.");
  const payload = { variant };
  const command = { commandId, expectedRevision, schemaId: "urn:factory:projects:ProjectLifecycleCommand:1", payload };
  const request = commandRequest("ControlProjectLifecycle", projectId, command, payload, "api");
  const result = await directory.control(
    context,
    { ...request, payload, preconditions: { expectedRevision } },
    lifecycleChange(projectId, variant),
    setupDigest,
  );
  return result.disposition;
}
