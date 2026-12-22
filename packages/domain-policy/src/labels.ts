import type {
  Destination,
  Digest,
  Id,
  Labels,
  Provenance,
  ReleaseReceipt,
  SettingsValues,
} from "@acharapakha/factory-contracts";

/** A discretionary egress capability a context holds: one whose destination or outgoing content it chooses. */
export type CapabilityId = Id;

/** What the label rules know about a context (a session, and through it its run, assignment and item). */
export interface ContextFacts {
  readonly labels: Labels;
  /** The discretionary egress capabilities it holds now. Empty means none. */
  readonly discretionaryEgress: readonly CapabilityId[];
}

/** Account IDs proven to be the owner's (the resolved `project.trust.sources`). */
export type TrustSources = SettingsValues["project.trust.sources"];

/** The resolved settings and connector facts that labelling at ingest reads. */
export interface TaintConfig {
  /** The resolved `taint.pinned_dependencies`. */
  readonly pinnedDependencies: SettingsValues["taint.pinned_dependencies"];
  /** Connector instances whose content is public. Content from any other source inside the boundary is sensitive. */
  readonly publicSources: readonly Id[];
}

/**
 * The authorship proof a connector verified for one revision, as stored with it: the author ID its API reported on
 * that exact revision of that object. Owner trust holds only for the provenance this record is bound to.
 */
export interface AuthorshipProof {
  readonly proofRef: Id;
  readonly connectorInstanceId: Id;
  readonly sourceObjectId: Id;
  readonly sourceRevision: Id;
  readonly authorAccountId: Id;
}

/** The grants a read resolves for a context that give it sensitive access (a private clone, private knowledge). */
export interface AccessGrants {
  readonly sensitive: readonly Id[];
}

/** A released copy as delivered: its receipt, and the digest and destination of what is actually delivered. */
export interface ReleasedCopy {
  readonly receipt: ReleaseReceipt;
  readonly payloadDigest: Digest;
  readonly destination: Destination;
}

/**
 * The outcome of presenting stored content to a context. `after` is the context once it can read the content;
 * its labels are what the enforcer commits before handing the content over. `strip` names the capabilities to
 * revoke first; `after` no longer holds them.
 */
export type Presentation =
  | { readonly kind: "present"; readonly after: ContextFacts }
  | { readonly kind: "strip"; readonly revoke: readonly CapabilityId[]; readonly after: ContextFacts };

const NONE: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

/** Sorted by code unit (never by locale), each once: so a join does not depend on argument order. */
function union(a: readonly Id[], b: readonly Id[]): Id[] {
  return [...new Set([...a, ...b])].sort();
}

/** The least labels covering both: a set flag stays set, and every source of either side is kept. */
export function joinLabels(a: Labels, b: Labels): Labels {
  return {
    untrusted: a.untrusted || b.untrusted,
    sensitive: a.sensitive || b.sensitive,
    uSources: union(a.uSources, b.uSources),
    sSources: union(a.sSources, b.sSources),
  };
}

/** The source kinds that may prove owner authorship of one revision. */
const OWNER_KINDS: ReadonlySet<string> = new Set(["owner_channel", "owner_verified_tracker"]);

/**
 * True when `proof` is the proof this provenance names, for its connector, object and revision, and its author is
 * the producer, a human acting for itself (a relayed producer proves nothing). An absent field never matches.
 */
function proofBinds(p: Provenance, proof: AuthorshipProof | undefined): proof is AuthorshipProof {
  const { producer } = p;
  return (
    proof !== undefined &&
    p.authorshipProofRef !== undefined &&
    proof.proofRef === p.authorshipProofRef &&
    p.connectorInstanceId !== undefined &&
    proof.connectorInstanceId === p.connectorInstanceId &&
    p.sourceObjectId !== undefined &&
    proof.sourceObjectId === p.sourceObjectId &&
    p.sourceRevision !== undefined &&
    proof.sourceRevision === p.sourceRevision &&
    proof.authorAccountId === producer.actorId &&
    producer.kind === "human" &&
    producer.via === undefined &&
    producer.onBehalfOf === undefined
  );
}

function untrustedAtIngest(
  p: Provenance,
  trust: TrustSources,
  cfg: TaintConfig,
  proof: AuthorshipProof | undefined,
): boolean {
  if (OWNER_KINDS.has(p.sourceKind)) return !(proofBinds(p, proof) && trust.includes(proof.authorAccountId));
  if (p.sourceKind === "dependency") return cfg.pinnedDependencies !== "trusted";
  // Factory-written content carries the labels of the context that wrote it, already in `p.labels`.
  if (p.sourceKind === "factory_session") return false;
  return true;
}

function sensitiveAtIngest(p: Provenance, cfg: TaintConfig): boolean {
  if (p.sourceKind === "web" || p.sourceKind === "factory_session") return false;
  return p.connectorInstanceId === undefined || !cfg.publicSources.includes(p.connectorInstanceId);
}

/**
 * Labels for content entering through a connector. Untrusted unless an owner-authored revision is proven, by the
 * verified `proof` bound to exactly this provenance, from a trusted account, or it is a pinned dependency the settings trust; unknown provenance is untrusted. Sensitive
 * unless it comes from the web or a public source. Never below the labels the provenance already carries.
 */
export function labelOnIngest(p: Provenance, trust: TrustSources, cfg: TaintConfig, proof?: AuthorshipProof): Labels {
  const u = untrustedAtIngest(p, trust, cfg, proof);
  const s = sensitiveAtIngest(p, cfg);
  const own: Labels = {
    untrusted: u,
    sensitive: s,
    uSources: u ? [p.provenanceId] : [],
    sSources: s ? [p.provenanceId] : [],
  };
  return joinLabels(p.labels, own);
}

/** The labels of a mounted revision: the join over its parents and its change set. Never a clear. */
export function snapshotLabels(parents: readonly Labels[], changeSet: Labels): Labels {
  return parents.reduce(joinLabels, joinLabels(NONE, changeSet));
}

/** A context once content is readable to it: it joins what it received, and sensitive access sets S. */
export function contextAfterReceive(ctx: ContextFacts, received: Labels, access: AccessGrants): ContextFacts {
  const granted: Labels = { ...NONE, sensitive: access.sensitive.length > 0, sSources: [...access.sensitive] };
  return { ...ctx, labels: joinLabels(joinLabels(ctx.labels, received), granted) };
}

/** The capabilities to revoke so that the context is never U, S and holding discretionary egress at once. */
export function capabilitiesToRevoke(ctx: ContextFacts): readonly CapabilityId[] {
  return ctx.labels.untrusted && ctx.labels.sensitive ? ctx.discretionaryEgress : [];
}

/**
 * The destination fields a release is bound to: every field except when its facts were checked (`factsRevision`,
 * `checkedAt`), which does not change where it is.
 */
const BOUND = [
  "effectClass",
  "connectorInstanceId",
  "targetRef",
  "audience",
  "reach",
  "shipping",
  "triggersExecutor",
] as const satisfies readonly (keyof Destination)[];
/** A field added to `Destination` fails typecheck here until it is bound above or named as unbound. */
type Unlisted = Exclude<keyof Destination, (typeof BOUND)[number] | "factsRevision" | "checkedAt">;
const everyFieldDecided: [Unlisted] extends [never] ? true : never = true;

/**
 * A release counts only for the exact copy at its exact destination and audience, and never where the destination's
 * consequences are unknown (`triggersExecutor: "unknown"` on either side is treated as triggering).
 */
function releaseHonoured(released: ReleasedCopy): boolean {
  const { receipt, payloadDigest, destination: at } = released;
  const bound = receipt.destination;
  return (
    everyFieldDecided &&
    // With the fields equal below, this also refuses an unknown delivery.
    bound.triggersExecutor !== "unknown" &&
    receipt.payloadDigest === payloadDigest &&
    receipt.audience === bound.audience &&
    BOUND.every((field) => bound[field] === at[field])
  );
}

/**
 * What a released copy contributes: its labels without the sensitive sources the receipt covers. A sensitive
 * source the receipt does not name stays, and so does S itself while any remains (or if the copy names none).
 */
function releasedLabels(content: Labels, receipt: ReleaseReceipt): Labels {
  const covered = new Set(receipt.sourceLabels.sSources);
  const remaining = content.sSources.filter((source) => !covered.has(source));
  const cleared = content.sSources.length > 0 && remaining.length === 0;
  return { ...content, sensitive: content.sensitive && !cleared, sSources: remaining };
}

/**
 * The one check every path from stored content to a context goes through. It computes the recipient's labels
 * after the read and, if they would be U and S while it holds discretionary egress, strips that egress. A released
 * copy at its exact destination and audience does not seed the sensitive sources its receipt covers; it never
 * clears U. `content` is the labels of the copy being delivered; `access` is the sensitive grants the read itself
 * resolves (a restricted artifact reference), empty when there are none. Omitted, access is unresolved: every
 * discretionary capability is stripped. The enforcer revokes, then commits `after.labels`, then returns the content; if either step fails it refuses the read.
 */
export function presentationCheck(
  recipient: ContextFacts,
  content: Labels,
  released?: ReleasedCopy,
  access?: AccessGrants,
): Presentation {
  const received =
    released !== undefined && releaseHonoured(released) ? releasedLabels(content, released.receipt) : content;
  const after = contextAfterReceive(recipient, received, access ?? { sensitive: [] });
  // Access not resolved is not "no grants": the read may still make the context S, so no egress survives it.
  const revoke = access === undefined ? after.discretionaryEgress : capabilitiesToRevoke(after);
  if (revoke.length === 0) return { kind: "present", after };
  return { kind: "strip", revoke, after: { ...after, discretionaryEgress: [] } };
}

/** The kind of source behind one untrusted label source, as stored with its provenance. */
export type UntrustedCause = "baseline" | "pinned_dependency" | "accepted_history" | "third_party";

const CAUSE_CLASS = {
  baseline: "baseline_only",
  pinned_dependency: "pinned_dependencies_only",
  accepted_history: "accepted_history_only",
  third_party: "third_party_content",
} as const satisfies Record<UntrustedCause, string>;

/** Why an item is untrusted, for measuring what taint costs: one kind of source, or `mixed`. */
export type CauseClass = (typeof CAUSE_CLASS)[UntrustedCause] | "mixed";

/** The class of an untrusted label's sources. Only an untrusted label has a cause, so there is at least one. */
export function causeOf(causes: readonly [UntrustedCause, ...UntrustedCause[]]): CauseClass {
  const [first, ...rest] = causes;
  return rest.every((c) => c === first) ? CAUSE_CLASS[first] : "mixed";
}
