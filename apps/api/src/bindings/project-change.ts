import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { type ClientPrincipal, type CommandId, validateCommandId } from "@acharapakha/factory-contracts";
import {
  addProtectedPath,
  allowQuestions,
  archiveProject,
  type Computer,
  PlaceRefusal,
  type PlaceWish,
  type ProjectChange,
  QuestionRefusal,
  switchPlace,
} from "@acharapakha/factory-features/projects/api";
import { openRepositories, ProvisionError, StorageRefusal } from "@acharapakha/factory-platform-db";
import {
  type Env,
  installedDefaults,
  loginStands,
  openProjectDatabase,
  ownerLogin,
  projectFileReader,
  SetupProblem,
} from "./project-operator.ts";
import { proveProjectChange } from "./project-proof.ts";

export function changeOptions(words: readonly string[]) {
  if (words.at(-1) === "--yes") throw new SetupProblem("Supply the preview digest after --yes.");
  const yes = words.at(-2) === "--yes" ? words.at(-1) : undefined;
  const args = yes === undefined ? words : words.slice(0, -2);
  const named = args.at(-2) === "--command-id";
  const commandId = named ? args.at(-1) : crypto.randomUUID();
  if (!validateCommandId(commandId)) throw new SetupProblem("Invalid command ID.");
  return { args: named ? args.slice(0, -2) : args, commandId, yes };
}

/** What the change of a place needs of the owner's file and of this computer. */
export const placeSources = (env: Env, platform: NodeJS.Platform = process.platform) => ({
  async file() {
    const file = await projectFileReader(env)();
    if (!file) return;
    const { project, environment, npmRegistry, approvalCode } = file;
    return { projectId: project.projectId, environment, npmRegistry, approvalCode };
  },
  computer: {
    platform,
    openPort: env.FACTORY_OPEN_PORT,
    exists: (path) => existsSync(path.replace(/^~(?=\/)/, homedir())),
  } satisfies Computer,
});

/** `asked` is the owner's own login on another device, which confirmed through the API, and the challenge it answered. */
export async function runChange(
  input: { projectId: string; commandId: CommandId } & (
    | { operation: "add_protected_path"; path: string }
    | { operation: "allow_questions"; expectedRevision: number }
    | { operation: "archive" }
    | ({ operation: "run_place" } & PlaceWish)
  ),
  env: Env,
  yes: string | undefined,
  platform: NodeJS.Platform = process.platform,
  asked?: { caller: ClientPrincipal; challengeId: string },
) {
  const { commandId } = input;
  const login = await ownerLogin(env);
  const owner = asked?.caller ?? login;
  if (owner.channel !== "api" && owner.channel !== "cli") throw new SetupProblem("Use the owner's terminal login.");
  await using closing = new AsyncDisposableStack();
  const { directory, service } = await openProjectDatabase(env, closing);
  const db = openRepositories(service);
  closing.defer(() => db.close().catch(() => {}));
  try {
    const read = projectFileReader(env);
    const approvalCodeForProject = async () => {
      const file = await read();
      if (file?.project.projectId !== input.projectId)
        throw new SetupProblem("Check the project file and its project ID.");
      return file.approvalCode;
    };
    const prove = async (change: ProjectChange) => {
      const approvalCode = await approvalCodeForProject();
      const proof = await proveProjectChange(change, db, env, {
        approvalCode,
        yes,
        challengeId: asked?.challengeId,
      });
      if ((await approvalCodeForProject()) !== approvalCode)
        throw new SetupProblem("The approval setting changed. Review the change again.");
      // The owner may have revoked this device while the terminal was waiting, or the other one while its request was.
      if ((await ownerLogin(env)).sessionId !== login.sessionId || !(await loginStands(owner, env)))
        throw new ProvisionError("identity_closed");
      return { proof, approvalCode };
    };
    if (input.operation === "run_place") {
      const { file, computer } = placeSources(env, platform);
      const receipt = await switchPlace(db, directory, owner, input, prove, file, computer);
      const message =
        input.place === "machine"
          ? "New tickets work directly on this Mac. Open tickets end where they began."
          : "New tickets work in the sandbox. Open tickets end where they began.";
      return JSON.stringify({ ...receipt, message }, null, 2);
    }
    if (input.operation === "allow_questions") {
      const receipt = await allowQuestions(db, directory, owner, input, await installedDefaults(env), prove, read);
      return JSON.stringify({ ...receipt, message: "Open tickets continue without the question tool." }, null, 2);
    }
    const receipt =
      input.operation === "add_protected_path"
        ? await addProtectedPath(db, directory, owner, input, await installedDefaults(env), prove)
        : await archiveProject(db, directory, owner, input, prove);
    return JSON.stringify(receipt, null, 2);
  } catch (error) {
    if (error instanceof SetupProblem) throw error;
    if (error instanceof ProvisionError) {
      if (error.code === "ticket_open")
        throw new SetupProblem(
          `A ticket is still open. Wait until it ends before ${input.operation === "allow_questions" ? "allowing a skill" : "adding a protected path"}.`,
        );
      throw error;
    }
    if (error instanceof QuestionRefusal || error instanceof PlaceRefusal) throw new SetupProblem(error.sentence);
    if (error instanceof StorageRefusal) {
      if (input.operation === "allow_questions" && (error.code === "stale_revision" || error.code === "invalid_input"))
        throw new SetupProblem("The settings revision is out of date or cannot be verified against setup.");
      if (error.code === "IDEMPOTENCY_CONFLICT")
        throw new SetupProblem("This command ID was used for different input.");
      if (error.code === "invalid_input")
        throw new SetupProblem(
          "Use a new relative path or a subtree ending in /**. The path may already be protected.",
        );
      if (error.code === "stale_revision" && input.operation === "archive")
        throw new SetupProblem("The project changed. Review the archive again.");
      if (error.code === "stale_revision" && input.operation === "run_place")
        throw new SetupProblem("The project, its file or its place changed. Review the change again.");
      if (error.code === "stale_revision")
        throw new SetupProblem("The settings changed or cannot be reconstructed. Check setup and try again.");
      if (error.code === "step_up_required")
        throw new SetupProblem("This confirmation expired. Review the change again.");
    }
    throw new SetupProblem(`Could not confirm the result. Repeat the same command with --command-id ${commandId}.`);
  }
}
