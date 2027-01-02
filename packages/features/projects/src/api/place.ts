import type { ClientPrincipal, CommandId, SettingsSnapshotResult } from "@acharapakha/factory-contracts";
import type { ProjectChange, RunPlace } from "@acharapakha/factory-domain/policy";
import {
  type openRepositories,
  type PlaceAccess,
  ProvisionError,
  readProjectSetup,
  readProjectStatus,
  readRunPlace,
  replayCommand,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import type { openDirectory, ProjectChangeRequest } from "@acharapakha/factory-platform-db/provision";
import { type ProjectEnvironment, projectEnvironment } from "../environment.ts";
import { checkedProjectChange, type ProveProjectChange, projectChangePreview } from "./proof.ts";
import { ownerScopes } from "./settings.ts";

export type { RunPlace };

type Repositories = Pick<ReturnType<typeof openRepositories>, "resolveScope">;

/** A refusal in words for the owner. It names no value of the file. */
export class PlaceRefusal extends StorageRefusal {
  readonly sentence: string;
  constructor(sentence: string) {
    super("invalid_input");
    this.sentence = sentence;
  }
}

/** What the owner's file in force says, or undefined if the file can't be read or names another project. */
export type EnvironmentReader = () => Promise<
  { projectId: string; environment: ProjectEnvironment | undefined; npmRegistry: boolean } | undefined
>;

/** The computer that the factory runs on. */
export interface Computer {
  readonly platform: NodeJS.Platform;
  /** A port of the factory that a test run outside a container could reach, if there is one. */
  readonly openPort?: string | undefined;
  /** Whether the owner named a file or folder that is there. It can start with `~/`. */
  exists(path: string): boolean;
}

/** The owner's wish. Folders and commands that it leaves out are those of the project file. */
export interface PlaceWish {
  readonly projectId: string;
  readonly commandId: CommandId;
  readonly place: RunPlace;
  readonly readable?: string[] | undefined;
  readonly commands?: Record<string, string> | undefined;
}

async function accessOf(read: EnvironmentReader, { projectId, place, readable, commands }: PlaceWish) {
  if (place === "sandbox") {
    if (readable || commands)
      throw new PlaceRefusal(
        "Folders and commands can be named only for work on this Mac. The sandbox has the file's.",
      );
    return { place } satisfies PlaceAccess;
  }
  const file = await read();
  if (file?.projectId !== projectId)
    throw new PlaceRefusal("The project file cannot be read or names another project.");
  if (file.npmRegistry)
    throw new PlaceRefusal(
      "This project uses npmRegistry, which works only in the sandbox. Take it out of the file first.",
    );
  const checked = projectEnvironment({
    run: "machine",
    readable: readable ?? file.environment?.readable ?? [],
    commands: commands ?? file.environment?.commands ?? {},
  });
  if (!checked || typeof checked === "string") throw new PlaceRefusal(checked ?? "Name folders and commands.");
  return { place, readable: checked.readable ?? [], commands: checked.commands ?? {} } satisfies PlaceAccess;
}

const sameAccess = (a: PlaceAccess, b: PlaceAccess | undefined) =>
  a.place === "machine" &&
  b?.place === "machine" &&
  JSON.stringify([a.readable, Object.entries(a.commands).sort()]) ===
    JSON.stringify([b.readable, Object.entries(b.commands).sort()]);

/**
 * Where the agents of the project's new tickets work, and what the owner's file says. The owner's last confirmed
 * choice holds over the file.
 */
export async function readPlace(repositories: Repositories, owner: ClientPrincipal, projectId: string) {
  const { project } = await ownerScopes(repositories, owner, projectId);
  const place = await readRunPlace(project);
  if (!place) throw new ProvisionError("incomplete");
  return place;
}

/** The change that the wish comes to now, or the receipt if this command was carried out before. */
async function proposed(
  repositories: Repositories,
  owner: ClientPrincipal,
  wish: PlaceWish,
  read: EnvironmentReader,
  { platform, openPort, exists }: Computer,
) {
  const { projectId, commandId, place, readable, commands } = wish;
  const { project } = await ownerScopes(repositories, owner, projectId);
  const request: ProjectChangeRequest = {
    commandId,
    operationName: "run_place",
    target: projectId,
    payload: { place, ...(readable && { readable }), ...(commands && { commands }) },
    preconditions: {},
    originalSchemaId: "urn:factory:projects:SwitchProjectPlaceInput:1",
    causation: { variant: "root", correlationId: commandId },
    servingBuild: "api",
  };
  const receipt = await replayCommand(project, request);
  if (receipt) return { receipt };
  // Agents work outside a container only under the sandbox of macOS, so elsewhere nothing is switched.
  if (platform !== "darwin")
    throw new PlaceRefusal(
      "Agents can work directly only on a Mac. This computer isn't one, so they stay in the sandbox.",
    );
  if (place === "machine" && openPort)
    throw new PlaceRefusal(
      `A test run on this Mac can reach every port from 49152 up, and the factory uses ${openPort}. Give it a lower port and restart it first.`,
    );

  const status = await readProjectStatus(project);
  const setup = await readProjectSetup(project);
  const current = await readRunPlace(project);
  if (!status || status.suspended) throw new ProvisionError("not_available");
  if (!setup?.snapshot || !current) throw new ProvisionError("incomplete");
  const access = await accessOf(read, wish);
  const missing = access.place === "machine" && access.readable.find((path) => !exists(path));
  if (missing) throw new PlaceRefusal(`${missing} isn't on this Mac. Name an existing file or folder.`);
  if (place === "sandbox" && current.place === "sandbox")
    throw new PlaceRefusal("New tickets already work in the sandbox.");
  if (sameAccess(access, current.chosen))
    throw new PlaceRefusal("New tickets already work directly on this Mac, with these folders and commands.");
  const change = (
    principal: ClientPrincipal,
    projectVersion: number,
    setupDigest: string,
    snapshot: SettingsSnapshotResult,
    access: PlaceAccess,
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
    readable: access.place === "machine" ? access.readable : [],
    commands: access.place === "machine" ? access.commands : {},
  });
  const first = change(owner, Number(status.revision), setup.digest, setup.snapshot, access);
  return { project, request, change, first };
}

/** The words that the owner has to confirm, with the digest that binds them, and the change they stand for. It changes nothing. */
export async function reviewPlace(...input: Parameters<typeof proposed>) {
  const found = await proposed(...input);
  if (found.receipt) return { receipt: found.receipt };
  const preview = projectChangePreview(found.first);
  if (!preview) throw new StorageRefusal("invalid_input");
  return { ...preview, change: found.first };
}

/**
 * The only way to move a project's new tickets between the sandbox and this computer, or to other folders and commands
 * on it. The owner of the installation and the project confirms exactly the words of the preview. Open tickets keep the
 * place they began in.
 */
export async function switchPlace(
  repositories: Repositories,
  directory: Pick<ReturnType<typeof openDirectory>, "commitChange">,
  owner: ClientPrincipal,
  wish: PlaceWish,
  prove: ProveProjectChange,
  read: EnvironmentReader,
  computer: Computer,
) {
  const found = await proposed(repositories, owner, wish, read, computer);
  if (found.receipt) return found.receipt;
  const { project, request, change, first } = found;
  const { proof, approvalCode } = await prove(first);
  // The file is read again, so a change of it while the owner read the preview makes the confirmation stale.
  const access = await accessOf(read, wish);
  return directory.commitChange(project, request, proof, ({ principal, projectVersion, stored, now }) => {
    const checked = checkedProjectChange(
      change(principal, projectVersion, stored.digest, stored.snapshot, access),
      proof,
      now,
      approvalCode,
    );
    if (checked?.subject.operation !== "run_place") return;
    return { subject: { choices: checked.subject.choices, access }, subjectDigest: checked.subjectDigest };
  });
}
