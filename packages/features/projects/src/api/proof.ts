import { type ClientPrincipal, QUESTION_DENY } from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err, type Instant, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import {
  issueChallenge,
  type ProjectChange,
  projectChangeId,
  projectChangeSubject,
  STEP_UP_TTL_MS,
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
  /** The challenge that a waiting `yes` was given to. Words that were shown again later have another one. */
  readonly challengeId?: string | undefined;
  /** `yes` answers words that an earlier call showed. */
  review?(preview: string, digest: string): "yes" | undefined;
  stepUp(owner: ProjectContext): Promise<
    Pick<StepUp, "challenge" | "verify"> & {
      /** Database time sampled by the connector in its last transaction. */
      sampledAt(): number;
      /** The unanswered challenge of this login for exactly this content, and database time. It can be expired. */
      waiting(
        approvalId: string,
        aggregateDigest: string,
        session: string,
      ): Promise<{ challengeId: string; issuedAt: number; at: number } | undefined>;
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

/** What agents can do on this computer, in the words that the runner says at each start of such a project. */
function placePreview(subject: Extract<Subject, { operation: "run_place" }>) {
  const { projectId, place, choices, readable, commands } = subject;
  const count = `\nPlace choice ${choices} → ${choices + 1}`;
  const open = "Open tickets end where they began.";
  if (place === "sandbox")
    return `From the next ticket on, the agents of ${projectId} work in the sandbox again. ${open}${count}`;
  // Quoted, so that no character of a name or a command can hide or imitate a line of these words.
  const folders = readable.map((path) => JSON.stringify(path)).join(", ");
  const given = Object.entries(commands).map(([name, command]) => `${name}: ${JSON.stringify(command)}`);
  return (
    [
      `From the next ticket on, the agents of ${projectId} work directly on this Mac, without a container. ${open}`,
      `Their commands can read the ticket's checkout, the system and developer tools, Homebrew without its etc and var, and ${folders || "nothing else you named"}.`,
      "They have none of your logins, so a tool or a private registry that needs one fails.",
      "An agent that writes code can't call a server it starts itself. A test that reproduces a bug can reach every program here that listens on a port from 49152 up.",
      given.length ? `The factory gives them these commands: ${given.join("; ")}.` : "They get no commands.",
    ].join("\n") + count
  );
}

function preview(subject: Subject) {
  const { projectId, projectVersion, expectedRevision } = subject;
  if (subject.operation === "run_place") return placePreview(subject);
  return subject.operation === "archive"
    ? `Archive ${projectId} permanently. Earlier tickets and changes stay readable.\nProject version ${projectVersion} → ${projectVersion + 1}`
    : subject.operation === "allow_questions"
      ? `Take back these denials of ${projectId} for new tickets: ${subject.removals.join(", ")}.${subject.removals.includes(QUESTION_DENY) ? " Agents may then ask questions. Open tickets continue without the tool." : ""}\nProject revision ${expectedRevision} → ${expectedRevision + 1}`
      : `Add ${JSON.stringify(subject.path)} to policy.protected_paths for ${projectId}. Existing protections stay. This cannot be undone.\nProject revision ${expectedRevision} → ${expectedRevision + 1}`;
}

function instant(value: number): value is Instant {
  return Number.isSafeInteger(value) && value >= 0;
}

/** The words for the owner and the digest that binds them. A retry can generate a new command ID, so it isn't in it. */
export function projectChangePreview(change: ProjectChange) {
  const subject = projectChangeSubject(change);
  if (!subject) return undefined;
  const { commandId: _, ...scope } = subject;
  return { text: preview(subject), digest: subjectDigest(scope) };
}

/** The checked change, its words and the owner's connector. The challenge binds the whole subject, with its command ID. */
async function opened(change: ProjectChange, host: Pick<ProofHost, "ownerScope" | "stepUp">) {
  const subject = projectChangeSubject(change);
  const shown = projectChangePreview(change);
  if (!subject || !shown) return err("invalid_change" as const);
  const { principal, projectId } = subject;
  const owner = await host.ownerScope(principal, "_instance");
  if (!owner || projectId === owner.projectId || !(await host.ownerScope(principal, projectId)))
    return err("not_owner" as const);
  const connect = async () => ({
    connector: await host.stepUp(owner),
    binding: [projectChangeId(projectId), subjectDigest(subject), principal.sessionId] as const,
  });
  return ok({ subject, shown, connect });
}

/** Issues the challenge for words that are shown now and confirmed by a later call of the same login. */
export async function offerProjectChange(change: ProjectChange, host: Pick<ProofHost, "ownerScope" | "stepUp">) {
  const found = await opened(change, host);
  if (!found.ok) return found;
  const { connector, binding } = await found.value.connect();
  const challenge = await connector.challenge(...binding);
  return challenge.ok ? ok(found.value.shown) : err(challenge.error.kind);
}

/** The challenge of these words, if this login was shown them less than five minutes ago and has not answered yet. */
export async function projectChangeOffered(change: ProjectChange, host: Pick<ProofHost, "ownerScope" | "stepUp">) {
  const found = await opened(change, host);
  if (!found.ok) return undefined;
  const { connector, binding } = await found.value.connect();
  const waiting = await connector.waiting(...binding);
  return waiting && waiting.at - waiting.issuedAt < STEP_UP_TTL_MS ? waiting.challengeId : undefined;
}

/** The connector consumes the challenge even if the write later rolls back. */
export async function confirmProjectChange(
  change: ProjectChange,
  host: ProofHost,
): Promise<Result<Verified, StepUpError["kind"] | "not_owner" | "invalid_change">> {
  const found = await opened(change, host);
  if (!found.ok) return found;
  const { subject, shown, connect } = found.value;
  const { text } = shown;
  const reviewed = host.review?.(text, shown.digest);
  const { approvalCode } = host;
  const { connector, binding } = await connect();
  const [approvalId, aggregateDigest] = binding;
  // An answer to words of an earlier call counts only for the challenge that was issued with them.
  const offered = reviewed && subject.operation === "run_place";
  const waiting = offered ? await connector.waiting(...binding) : undefined;
  if (offered && (!waiting || (host.challengeId ?? waiting.challengeId) !== waiting.challengeId))
    return err("challenge_closed");
  const challenge = waiting ? ok(waiting.challengeId) : await connector.challenge(...binding);
  if (!challenge.ok) return err(challenge.error.kind);
  const issuedAt = waiting ? waiting.issuedAt : connector.sampledAt();
  if (!instant(issuedAt)) return err("unavailable");
  const issued = issueChallenge({ challengeId: challenge.value, approvalId, aggregateDigest, issuedAt });
  const input = reviewed ?? (await host.readAnswer(`${text}\nCommand ${subject.commandId}\n`));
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
