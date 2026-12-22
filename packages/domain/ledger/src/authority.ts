import type { ActorRef, Citation, EvidenceBody } from "@acharapakha/factory-contracts";

/** Authenticated owner channels that may carry an `owner_verbatim` citation. */
export const OWNER_CHANNELS: ReadonlySet<string> = new Set(["cli", "web", "ios", "macos", "api"]);

/** Entry kinds a human owner may write with `owner` basis. */
export const OWNER_KINDS: ReadonlySet<EvidenceBody["variant"]> = new Set(["claim", "decision", "correction"]);

/** Authority level of a ledger entry or follow-up producer. */
export type Authority = "owner" | "trusted" | "agent";

const TRUSTED_MACHINE_KINDS: ReadonlySet<ActorRef["kind"]> = new Set(["service", "connector", "instance"]);

/** Whether two actor references identify the same principal in the same factory instance. */
export function sameActor(a: ActorRef, b: ActorRef): boolean {
  return a.actorId === b.actorId && a.instanceId === b.instanceId;
}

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

/** Whether an entry of `kind` in `projectId` may cite an `_instance` citation. */
export function allowsInstanceCitation(
  projectId: string,
  kind: EvidenceBody["variant"],
  machineScope?: boolean,
): boolean {
  return projectId === "_instance" || (machineScope === true && kind === "decision");
}

/** Whether a citation belongs to `projectId`, or to `_instance` when machine scope is permitted. */
export function citationInScope(citation: Citation, projectId: string, allowInstance: boolean): boolean {
  if (citation.projectId === projectId) return true;
  return allowInstance && citation.projectId === "_instance";
}

/**
 * Whether `citation` is an authenticated `owner_verbatim` citation authored by `producer` (matching both
 * `actorId` and `instanceId`) and within scope for an entry of `kind` (and optional `machineScope`) in `projectId`.
 */
export function isValidOwnerCitationFor(
  producer: ActorRef,
  citation: Citation | undefined,
  projectId: string,
  kind: EvidenceBody["variant"],
  machineScope?: boolean,
): citation is Citation {
  if (!isHumanOwner(producer) || !OWNER_KINDS.has(kind) || citation === undefined) return false;
  if (!isOwnerVerbatimCitation(citation) || !sameActor(producer, citation.actor)) return false;
  return citationInScope(citation, projectId, allowsInstanceCitation(projectId, kind, machineScope));
}

/**
 * Derives a producer's authority from the stored actor and (for owners) an authenticated
 * `owner_verbatim` citation belonging to the same human actor and factory instance. Never inspects entry text.
 */
export function authorityOf(producer: ActorRef, citation?: Citation | null): Authority {
  if (
    isHumanOwner(producer) &&
    citation !== undefined &&
    citation !== null &&
    isOwnerVerbatimCitation(citation) &&
    sameActor(producer, citation.actor)
  ) {
    return "owner";
  }
  if (isTrustedMachine(producer)) {
    return "trusted";
  }
  return "agent";
}
