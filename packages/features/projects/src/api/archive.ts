import type { ClientPrincipal, CommandId, SettingsSnapshotResult } from "@acharapakha/factory-contracts";
import type { ProjectChange, StepUpState } from "@acharapakha/factory-domain/policy";
import { projectTransition } from "@acharapakha/factory-domain/settings";
import {
  type openRepositories,
  ProvisionError,
  readProjectSetup,
  replayCommand,
} from "@acharapakha/factory-platform-db";
import type { openDirectory, ProjectChangeRequest } from "@acharapakha/factory-platform-db/provision";
import { checkedProjectChange } from "./proof.ts";
import { ownerScopes } from "./settings.ts";

/** Archive keeps the setup as it was. No installed defaults or project file are needed. */
export async function archiveProject(
  repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">,
  directory: Pick<ReturnType<typeof openDirectory>, "archivePreview" | "commitChange">,
  owner: ClientPrincipal,
  { projectId, commandId }: { projectId: string; commandId: CommandId },
  prove: (change: ProjectChange) => Promise<Extract<StepUpState, { tag: "verified" }>>,
) {
  const { project } = await ownerScopes(repositories, owner, projectId);
  const request: ProjectChangeRequest = {
    commandId,
    operationName: "archive",
    target: projectId,
    payload: { variant: "archive" },
    preconditions: {},
    originalSchemaId: "urn:factory:projects:ProjectLifecycleCommand:1",
    causation: { variant: "root", correlationId: commandId },
    servingBuild: "api",
  };
  const replay = await replayCommand(project, request);
  if (replay) return replay;

  const { tag, version, blockers } = await directory.archivePreview({
    projectId: project.projectId,
    owner: owner.actor,
  });
  if (blockers.length)
    throw new ProvisionError("archive_blocked", blockers.map(({ kind, id }) => `${kind} ${id}`).join(", "));
  const setup = await readProjectSetup(project);
  if (!setup?.snapshot || !setup.ownerLayer) throw new ProvisionError("incomplete");
  const change = (
    principal: ClientPrincipal,
    projectVersion: number,
    setupDigest: string,
    snapshot: SettingsSnapshotResult,
  ): ProjectChange => ({
    operation: "archive",
    principal,
    projectId,
    commandId,
    projectVersion,
    setupDigest,
    expectedRevision: Number(snapshot.layerRevisionRefs.at(-1)?.revision),
    snapshotRef: snapshot.snapshotRef,
    layerRevisionRefs: snapshot.layerRevisionRefs,
  });
  const proof = await prove(change(owner, version, setup.digest, setup.snapshot));
  return directory.commitChange(project, request, proof, ({ principal, projectVersion, stored, now }) => {
    const checked = checkedProjectChange(change(principal, projectVersion, stored.digest, stored.snapshot), proof, now);
    if (checked?.subject.operation !== "archive") return;
    // The operator has just checked the blockers again while holding the project row.
    const transition = projectTransition(
      { projectId: project.projectId, tag },
      { type: "owner_archive_t3", proofFresh: true, versionMatches: version === projectVersion, outstanding: [] },
    );
    if (transition.ok && transition.value.state.tag === checked.subject.lifecycle)
      return { subject: checked.subject, subjectDigest: checked.subjectDigest };
  });
}
