import type { ClientPrincipal, CommandId, SettingsSnapshotResult } from "@acharapakha/factory-contracts";
import type { ProjectChange, RunPlace } from "@acharapakha/factory-domain/policy";
import {
  type openRepositories,
  ProvisionError,
  readProjectSetup,
  readRunPlace,
  replayCommand,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import type { openDirectory, ProjectChangeRequest } from "@acharapakha/factory-platform-db/provision";
import type { ProjectEnvironment } from "../environment.ts";
import { checkedProjectChange, type ProveProjectChange } from "./proof.ts";
import { ownerScopes } from "./settings.ts";

export type { RunPlace };

/** A refusal in words for the owner. It names no value of the file. */
export class PlaceRefusal extends StorageRefusal {
  readonly sentence: string;
  constructor(sentence: string) {
    super("invalid_input");
    this.sentence = sentence;
  }
}

/** The environment of the owner's file in force, or undefined if the file can't be read or names another project. */
export type EnvironmentReader = () => Promise<
  { projectId: string; environment: ProjectEnvironment | undefined } | undefined
>;

async function shown(read: EnvironmentReader, projectId: string) {
  const file = await read();
  if (file?.projectId !== projectId)
    throw new PlaceRefusal("The project file cannot be read or names another project.");
  const { readable = [], commands = {} } = file.environment ?? {};
  return {
    readable: [...readable],
    commands: Object.entries(commands).map(([name, command]) => `${name}: ${command}`),
  };
}

/**
 * Where the agents of the project's new tickets work, and what the owner's file says. The owner's last confirmed
 * choice holds over the file.
 */
export async function readPlace(
  repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">,
  owner: ClientPrincipal,
  projectId: string,
) {
  const { project } = await ownerScopes(repositories, owner, projectId);
  const place = await readRunPlace(project);
  if (!place) throw new ProvisionError("incomplete");
  return place;
}

/**
 * The only way to move a project's new tickets between the sandbox and this computer. The owner of the installation
 * and the project confirms exactly the words of the preview. Open tickets keep the place they began in.
 */
export async function switchPlace(
  repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">,
  directory: Pick<ReturnType<typeof openDirectory>, "inventory" | "commitChange">,
  owner: ClientPrincipal,
  { projectId, commandId, place }: { projectId: string; commandId: CommandId; place: RunPlace },
  prove: ProveProjectChange,
  read: EnvironmentReader,
  platform: NodeJS.Platform,
) {
  const { project } = await ownerScopes(repositories, owner, projectId);
  const request: ProjectChangeRequest = {
    commandId,
    operationName: "run_place",
    target: projectId,
    payload: { place },
    preconditions: {},
    originalSchemaId: "urn:factory:projects:ProjectPlaceCommand:1",
    causation: { variant: "root", correlationId: commandId },
    servingBuild: "api",
  };
  const replay = await replayCommand(project, request);
  if (replay) return replay;
  // Agents work outside a container only under the sandbox of macOS, so elsewhere nothing is switched.
  if (platform !== "darwin")
    throw new PlaceRefusal(
      "Agents can work directly only on a Mac. This computer isn't one, so they stay in the sandbox.",
    );

  const inventory = await directory.inventory(owner);
  const row = inventory.projects.find((entry) => entry.projectId === projectId);
  if (row?.lifecycle !== "active") throw new ProvisionError("not_available");
  const setup = await readProjectSetup(project);
  const current = await readRunPlace(project);
  if (!setup?.snapshot || !current) throw new ProvisionError("incomplete");
  if (current.place === place)
    throw new PlaceRefusal(
      place === "machine"
        ? "New tickets already work directly on this Mac."
        : "New tickets already work in the sandbox.",
    );
  const change = (
    principal: ClientPrincipal,
    projectVersion: number,
    setupDigest: string,
    snapshot: SettingsSnapshotResult,
    what: Awaited<ReturnType<typeof shown>>,
  ): ProjectChange => ({
    operation: "run_place",
    principal,
    projectId,
    commandId,
    projectVersion,
    setupDigest,
    expectedRevision: Number(snapshot.layerRevisionRefs.at(-1)?.revision),
    snapshotRef: snapshot.snapshotRef,
    layerRevisionRefs: snapshot.layerRevisionRefs,
    place,
    current: current.place,
    choices: current.choices,
    ...what,
  });
  const before = await shown(read, projectId);
  const { proof, approvalCode } = await prove(change(owner, row.version, setup.digest, setup.snapshot, before));
  // The file is read again, so a change of it while the owner read the preview makes the confirmation stale.
  const after = await shown(read, projectId);
  return directory.commitChange(project, request, proof, ({ principal, projectVersion, stored, now }) => {
    const checked = checkedProjectChange(
      change(principal, projectVersion, stored.digest, stored.snapshot, after),
      proof,
      now,
      approvalCode,
    );
    if (checked?.subject.operation !== "run_place") return;
    const { place: chosen, choices } = checked.subject;
    return { subject: { place: chosen, choices }, subjectDigest: checked.subjectDigest };
  });
}
