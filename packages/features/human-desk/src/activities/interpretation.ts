import {
  type Citation,
  checkRules,
  type DeskBody,
  type DeskClaim,
  type DeskThread,
  type Message,
  validateCitation,
  validateDeskBody,
  validateDeskClaim,
  validateDeskThread,
  validateId,
  type WorkContext,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { authorityOf, quoteOccurs } from "@acharapakha/factory-domain/ledger";
import { type DeskScope, scopedContext, scopedMessage, validScope } from "./summary.ts";

type InvalidInterpretation = "invalid_interpretation";

function closed(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Reflect.ownKeys(value).every((key) => typeof key === "string" && keys.includes(key))
  );
}

function usableText(value: unknown): value is string {
  // Permit ordinary multiline prose and reject terminal escape and direction controls.
  return (
    typeof value === "string" &&
    value.isWellFormed() &&
    value.trim().length > 0 &&
    ![...value].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return (
        (code < 32 && code !== 9 && code !== 10 && code !== 13) ||
        (code >= 127 && code <= 159) ||
        (code >= 0x202a && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069)
      );
    })
  );
}

export function statusClaim(message: Message): DeskClaim | undefined {
  const { value } = message.body;
  if (message.kind !== "status" || value.variant !== "inline" || value.data.variant !== "status") return;
  if (usableText(value.data.text))
    return { text: value.data.text, status: "reported", sourceRefs: [message.messageId] };
}

function entryClaim(entry: WorkContext["entries"][number], full: boolean): DeskClaim | undefined {
  // Facts carry no type discriminator here. A check-in fact can appear inline in
  // a shallow briefing without its check-in reference list.
  if (entry.disputed || !usableText(entry.statement)) return;
  const source = { text: entry.statement, sourceRefs: [entry.ref.id] };
  if (entry.kind === "fact") {
    if (full && authorityOf(entry.producer) === "trusted") return { ...source, status: "verified" };
    return;
  }
  switch (entry.standing) {
    case "verified":
    case "user_confirmed":
    case "reported":
      return { ...source, status: entry.standing };
    case "unverified":
      if (usableText(entry.verifyBy)) return { ...source, status: "unverified", verifyBy: entry.verifyBy };
  }
}

export function validateInterpretation(
  scope: DeskScope,
  context: WorkContext | undefined,
  replies: readonly Message[],
  input: unknown,
): Result<readonly DeskClaim[], InvalidInterpretation> {
  if (
    !validScope(scope) ||
    (context !== undefined && !scopedContext(scope, context)) ||
    !closed(input, ["selections", "hypotheses"]) ||
    !Array.isArray(input.selections) ||
    (input.hypotheses !== undefined && !Array.isArray(input.hypotheses))
  ) {
    return err("invalid_interpretation");
  }

  const sources = new Map<string, DeskClaim | undefined>();
  const checkIns = new Set(context?.checkIns.map(({ id }) => id));
  for (const entry of context?.entries ?? []) {
    const id = entry.ref.id;
    sources.set(id, sources.has(id) || checkIns.has(id) ? undefined : entryClaim(entry, context?.depth === "full"));
  }
  for (const reply of replies) {
    if (!scopedMessage(scope, reply)) return err("invalid_interpretation");
    sources.set(reply.messageId, sources.has(reply.messageId) ? undefined : statusClaim(reply));
  }

  const claims: DeskClaim[] = [];
  const selected = new Set<string>();
  const selections: readonly unknown[] = input.selections;
  for (const id of selections) {
    if (!validateId(id) || selected.has(id)) return err("invalid_interpretation");
    const claim = sources.get(id);
    if (claim === undefined || !validateDeskClaim(claim)) return err("invalid_interpretation");
    claims.push(claim);
    selected.add(id);
  }

  const hypotheses: readonly unknown[] = input.hypotheses ?? [];
  for (const hypothesis of hypotheses) {
    if (
      !closed(hypothesis, ["text", "sourceRefs", "verifyBy"]) ||
      !usableText(hypothesis.text) ||
      !usableText(hypothesis.verifyBy)
    ) {
      return err("invalid_interpretation");
    }
    const claim = { ...hypothesis, status: "unverified" };
    if (
      !validateDeskClaim(claim) ||
      claim.sourceRefs.some((id) => !sources.get(id)) ||
      new Set(claim.sourceRefs).size !== claim.sourceRefs.length
    ) {
      return err("invalid_interpretation");
    }
    claims.push(claim);
  }
  return ok(claims);
}

export interface DraftBasis {
  readonly citation: Citation;
  readonly thread: DeskThread;
  readonly draftId: string;
  readonly baseRevision: string;
  readonly reviewedThrough: number;
  readonly conflicts: readonly string[];
}

export interface ValidatedDraft {
  readonly body: Extract<DeskBody, { variant: "draft" }>;
  readonly quotedBasis: string;
}

export function validateDraft(
  scope: DeskScope,
  basis: DraftBasis,
  input: unknown,
): Result<ValidatedDraft, InvalidInterpretation> {
  const { citation, thread } = basis;
  if (
    !validScope(scope) ||
    !validateDeskThread(thread) ||
    thread.itemId !== scope.itemId ||
    thread.runId !== scope.runId ||
    !validateCitation(citation) ||
    citation.projectId !== scope.projectId ||
    citation.itemId !== scope.itemId ||
    authorityOf(citation.actor, citation) !== "owner" ||
    checkRules(citation, { projectId: scope.projectId, schemaId: "urn:factory:evidence:Citation:1" }).length > 0 ||
    !closed(input, ["text", "quote"]) ||
    !usableText(input.text) ||
    !usableText(input.quote) ||
    !quoteOccurs(citation.text, input.quote) ||
    new Set(basis.conflicts).size !== basis.conflicts.length
  ) {
    return err("invalid_interpretation");
  }

  const body: ValidatedDraft["body"] = {
    variant: "draft",
    state: "drafted",
    draftId: basis.draftId,
    citationRef: citation.citationId,
    interpretation: input.text,
    baseRevision: basis.baseRevision,
    reviewedThrough: basis.reviewedThrough,
    conflicts: [...basis.conflicts],
    target: thread.runId === undefined ? { variant: "item" } : { variant: "run", runId: thread.runId },
  };
  return validateDeskBody(body) ? ok({ body, quotedBasis: input.quote }) : err("invalid_interpretation");
}
