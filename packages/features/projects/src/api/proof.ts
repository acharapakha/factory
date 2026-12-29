import { type ClientPrincipal, QUESTION_DENY } from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err, type Instant, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import {
  issueChallenge,
  type ProjectChange,
  projectChangeId,
  projectChangeSubject,
  type StepUpState,
  stepUpTransition,
  verifiedProjectChange,
} from "@acharapakha/factory-domain/policy";
import type { ProjectContext } from "@acharapakha/factory-platform-db";
import type { StepUp, StepUpError } from "@acharapakha/factory-ports/step-up";

type Verified = Extract<StepUpState, { tag: "verified" }>;
export type ProveProjectChange = (change: ProjectChange) => Promise<{ proof: Verified; approvalCode: boolean }>;
type Subject = NonNullable<ReturnType<typeof projectChangeSubject>>;

interface ProofHost {
  readonly approvalCode: boolean;
  ownerScope(principal: ClientPrincipal, ref: string): Promise<ProjectContext | undefined>;
  review?(preview: string, digest: string): "yes" | undefined;
  stepUp(owner: ProjectContext): Promise<
    Pick<StepUp, "challenge" | "verify"> & {
      /** Database time sampled by the connector in its last transaction. */
      sampledAt(): number;
    }
  >;
  readAnswer(preview: string): Promise<string>;
}

function subjectDigest(subject: Omit<Subject, "commandId">) {
  const plain: JsonValue = JSON.parse(JSON.stringify(subject));
  return digest(plain);
}

/** Rebuild the subject from the locked rows, the current login and the original request. */
export function checkedProjectChange(change: ProjectChange, proof: StepUpState, now: Instant, approvalCode = true) {
  const subject = projectChangeSubject(change);
  if (!subject) return undefined;
  const hash = subjectDigest(subject);
  if (!verifiedProjectChange(subject.projectId, hash, proof, now, approvalCode)) return undefined;
  return { subject, subjectDigest: hash };
}

function preview(subject: Subject) {
  const { projectId, projectVersion, expectedRevision } = subject;
  return subject.operation === "archive"
    ? `Archive ${projectId} permanently. Earlier tickets and changes stay readable.\nProject version ${projectVersion} → ${projectVersion + 1}`
    : subject.operation === "allow_questions"
      ? `Take back these denials of ${projectId} for new tickets: ${subject.removals.join(", ")}.${subject.removals.includes(QUESTION_DENY) ? " Agents may then ask questions. Open tickets continue without the tool." : ""}\nProject revision ${expectedRevision} → ${expectedRevision + 1}`
      : `Add ${JSON.stringify(subject.path)} to policy.protected_paths for ${projectId}. Existing protections stay. This cannot be undone.\nProject revision ${expectedRevision} → ${expectedRevision + 1}`;
}

function instant(value: number): value is Instant {
  return Number.isSafeInteger(value) && value >= 0;
}

/** The connector consumes the challenge even if the write later rolls back. */
export async function confirmProjectChange(
  change: ProjectChange,
  host: ProofHost,
): Promise<Result<Verified, StepUpError["kind"] | "not_owner" | "invalid_change">> {
  const subject = projectChangeSubject(change);
  if (!subject) return err("invalid_change");
  const { principal, projectId } = subject;
  const aggregateDigest = subjectDigest(subject);
  const owner = await host.ownerScope(principal, "_instance");
  if (!owner || projectId === owner.projectId || !(await host.ownerScope(principal, projectId)))
    return err("not_owner");

  // A retry can generate a new command ID. The challenge still binds the whole subject.
  const { commandId, ...scope } = subject;
  const text = preview(subject);
  const reviewed = host.review?.(text, subjectDigest(scope));
  const { approvalCode } = host;
  const connector = await host.stepUp(owner);
  const approvalId = projectChangeId(projectId);
  const challenge = await connector.challenge(approvalId, aggregateDigest, principal.sessionId);
  if (!challenge.ok) return err(challenge.error.kind);
  const issuedAt = connector.sampledAt();
  if (!instant(issuedAt)) return err("unavailable");
  const issued = issueChallenge({ challengeId: challenge.value, approvalId, aggregateDigest, issuedAt });
  const input = reviewed ?? (await host.readAnswer(`${text}\nCommand ${commandId}\n`));
  if (approvalCode && !/^[0-9]{6}$/.test(input)) return err("invalid_input");
  const answer = await connector.verify(challenge.value, input, aggregateDigest);
  if (!answer.ok) return err(answer.error.kind);
  const at = connector.sampledAt();
  if (!instant(at)) return err("unavailable");
  const result = stepUpTransition(issued, {
    type: "proof_received",
    proof: answer.value,
    at,
    scopeKind: approvalCode ? undefined : subject.kind,
  });
  if (!result.ok) return err(result.error.rejected === "challenge_expired" ? "challenge_expired" : "invalid_input");
  const { state } = result.value;
  if (state.tag !== "verified" || !checkedProjectChange(change, state, at, approvalCode)) return err("invalid_change");
  return ok(state);
}
