import {
  type ActorRef,
  type Citation,
  type CommandId,
  checkRules,
  type Digest,
  type Id,
  type Instant,
  type ItemId,
  type Labels,
  validateCitation,
} from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { isHumanOwner, OWNER_CHANNELS } from "./authority.ts";

/** A value-free reference to a part of a message that looked like a secret. */
export interface SecretFindingRef {
  readonly ruleId: string;
  readonly location: string;
}

/** Input to `cite`: raw channel text and metadata supplied by the capturing feature. */
export interface CiteInput {
  readonly citationId: Id;
  readonly projectId: string;
  readonly kind: "owner_verbatim" | "quoted_third_party";
  readonly channel: string;
  /** True only when the capturing feature verified an authenticated owner channel. */
  readonly authenticatedOwnerChannel?: boolean;
  readonly text: string;
  /** SHA-256 digest of the UTF-8 bytes of `text`, computed by the caller. */
  readonly textDigest: Digest;
  readonly itemId?: ItemId;
  readonly commandId?: CommandId;
  readonly quotedIn?: Id;
  readonly receivedAt: Instant;
  readonly actor: ActorRef;
  readonly labels: Labels;
  readonly provenanceRef: Id;
  /** Value-free secret scan findings; any finding refuses storage before commit. */
  readonly secretFindings?: readonly SecretFindingRef[];
}

/** Reason `cite` refused to build a citation; never carries the rejected text or any secret value. */
export type CiteRefusal =
  | { readonly rule: "channel_not_authenticated"; readonly message: string }
  | { readonly rule: "actor_not_owner"; readonly message: string }
  | { readonly rule: "empty_text"; readonly message: string }
  | { readonly rule: "contains_nul"; readonly message: string }
  | { readonly rule: "secret_suspected"; readonly parts: readonly SecretFindingRef[]; readonly message: string }
  | { readonly rule: "third_party_not_untrusted"; readonly message: string }
  | { readonly rule: "invalid_citation"; readonly issues: readonly string[]; readonly message: string };

/**
 * Checks whether `quote` occurs verbatim in `citationText` with no trimming, case folding,
 * line-ending conversion, or Unicode normalization. Only well-formed Unicode strings can match,
 * and an empty quote never matches.
 */
export function quoteOccurs(citationText: string, quote: string): boolean {
  return quote.length > 0 && citationText.isWellFormed() && quote.isWellFormed() && citationText.includes(quote);
}

/**
 * Builds an immutable `Citation` from exact channel text without modifying it.
 * Fails closed on unauthenticated owner channels, non-owner actors, NUL bytes, suspected secrets,
 * unlabelled third-party text, or contract violations.
 */
export function cite(input: CiteInput): Result<Citation, CiteRefusal> {
  if (input.kind === "owner_verbatim") {
    if (input.authenticatedOwnerChannel !== true || !OWNER_CHANNELS.has(input.channel)) {
      return err({
        rule: "channel_not_authenticated",
        message: "owner_verbatim citations require an authenticated owner channel",
      });
    }
    if (!isHumanOwner(input.actor)) {
      return err({
        rule: "actor_not_owner",
        message: "owner_verbatim citations require a human owner acting for themselves",
      });
    }
  } else if (input.labels.untrusted !== true || input.labels.uSources.length === 0) {
    return err({
      rule: "third_party_not_untrusted",
      message: "quoted_third_party citations must be labelled untrusted with at least one source",
    });
  }

  if (input.text.length === 0) {
    return err({ rule: "empty_text", message: "citation text must not be empty" });
  }
  if (input.text.includes("\u0000")) {
    return err({
      rule: "contains_nul",
      message: "citation text contains U+0000, which cannot be stored verbatim",
    });
  }
  if (input.secretFindings !== undefined && input.secretFindings.length > 0) {
    const parts = input.secretFindings.map((f) => ({ ruleId: f.ruleId, location: f.location }));
    return err({
      rule: "secret_suspected",
      parts,
      message: `suspected secret detected at ${parts.map((p) => `${p.ruleId} (${p.location})`).join(", ")}; resend without it`,
    });
  }

  const citation: Citation = {
    citationId: input.citationId,
    projectId: input.projectId,
    kind: input.kind,
    channel: input.channel,
    text: input.text,
    textDigest: input.textDigest,
    ...(input.itemId !== undefined ? { itemId: input.itemId } : {}),
    ...(input.commandId !== undefined ? { commandId: input.commandId } : {}),
    ...(input.quotedIn !== undefined ? { quotedIn: input.quotedIn } : {}),
    receivedAt: input.receivedAt,
    actor: input.actor,
    labels: input.labels,
    provenanceRef: input.provenanceRef,
  };

  if (!validateCitation(citation)) {
    const issues = (validateCitation.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`);
    return err({ rule: "invalid_citation", issues, message: `invalid citation: ${issues.join("; ")}` });
  }
  const violations = checkRules(citation, { projectId: input.projectId });
  if (violations.length > 0) {
    const issues = violations.map((v) => `${v.rule} at ${v.path || "/"}: ${v.what}`);
    return err({ rule: "invalid_citation", issues, message: `invalid citation: ${issues.join("; ")}` });
  }
  return ok(citation);
}
