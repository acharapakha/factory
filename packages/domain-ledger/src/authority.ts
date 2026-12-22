import type { ActorRef, Citation } from "@acharapakha/factory-contracts";

/** Authenticated owner channels that may carry an `owner_verbatim` citation. */
export const OWNER_CHANNELS: ReadonlySet<string> = new Set(["cli", "web", "ios", "macos", "api"]);

/** Authority level of a ledger entry or follow-up producer. */
export type Authority = "owner" | "trusted" | "agent";

const TRUSTED_MACHINE_KINDS: ReadonlySet<ActorRef["kind"]> = new Set(["service", "connector", "instance"]);

/** A human owner acting for themselves (never a delegated or non-human actor). */
export function isHumanOwner(actor: ActorRef): boolean {
  return actor.kind === "human" && actor.onBehalfOf === undefined;
}

/** A direct trusted machine actor (service, connector, or instance) acting for itself. */
export function isTrustedMachine(actor: ActorRef): boolean {
  return TRUSTED_MACHINE_KINDS.has(actor.kind) && actor.onBehalfOf === undefined && actor.via === undefined;
}

/** Whether a citation is an `owner_verbatim` record from an authenticated owner channel authored by a human owner. */
export function isOwnerVerbatimCitation(citation: Citation): boolean {
  return citation.kind === "owner_verbatim" && OWNER_CHANNELS.has(citation.channel) && isHumanOwner(citation.actor);
}

/** Whether a citation belongs to `projectId`, or to `_instance` when machine scope is permitted. */
export function citationInScope(citation: Citation, projectId: string, allowInstance: boolean): boolean {
  if (citation.projectId === projectId) return true;
  return allowInstance && citation.projectId === "_instance";
}

/**
 * Derives a producer's authority from the stored actor and (for owners) an authenticated
 * `owner_verbatim` citation. Never inspects entry text.
 */
export function authorityOf(producer: ActorRef, citation?: Citation | null): Authority {
  if (isHumanOwner(producer) && citation !== undefined && citation !== null && isOwnerVerbatimCitation(citation)) {
    return "owner";
  }
  if (isTrustedMachine(producer)) {
    return "trusted";
  }
  return "agent";
}
