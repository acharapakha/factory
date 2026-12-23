// The exact change an approval is bound to, as the check before the push stored it.
import type { DeskEvidence, ProjectId } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import type { StoredApproval } from "./card.ts";

/** All of it or nothing: the store checks the bytes against the digest that the approval names. */
export async function changeOf(
  files: Pick<ArtifactStore, "get">,
  projectId: ProjectId,
  { state, bundle }: StoredApproval,
  memberId: string,
): Promise<Result<DeskEvidence, "access_denied" | "POLICY_STORE_UNAVAILABLE">> {
  const member = bundle?.items.find(({ variant, ref }) => variant === "diff" && ref.id === memberId);
  if (!member) return err("access_denied");
  const read = await files.get(projectId, member.digest);
  if (!read.ok) return err("POLICY_STORE_UNAVAILABLE");
  return ok({
    projectId,
    entryId: state.scope.approvalId,
    memberId,
    mediaType: "text/x-diff",
    byteCount: read.value.byteLength,
    digest: member.digest,
    bytes: Buffer.from(read.value).toString("base64"),
    labels: member.ref.labels,
    provenanceRef: member.ref.provenanceRef,
    disclosureScopeRef: projectId,
  });
}
