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

function untrustedAtIngest(p: Provenance, trust: TrustSources, cfg: TaintConfig): boolean {
  if (OWNER_KINDS.has(p.sourceKind)) {
    // Proof is per revision of one object, from the account itself: a relayed producer proves nothing.
    const { producer } = p;
    const proven =
      p.authorshipProofRef !== undefined &&
      p.sourceObjectId !== undefined &&
      p.sourceRevision !== undefined &&
      producer.kind === "human" &&
      producer.via === undefined &&
      producer.onBehalfOf === undefined;
    return !(proven && trust.includes(producer.actorId));
  }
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
 * Labels for content entering through a connector. Untrusted unless an owner-authored revision is proven from a
 * trusted account, or it is a pinned dependency the settings trust; unknown provenance is untrusted. Sensitive
 * unless it comes from the web or a public source. Never below the labels the provenance already carries.
 */
export function labelOnIngest(p: Provenance, trust: TrustSources, cfg: TaintConfig): Labels {
  const u = untrustedAtIngest(p, trust, cfg);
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

/** A release counts only for the exact copy at its exact destination and audience. */
function releaseHonoured(released: ReleasedCopy): boolean {
  const { receipt, payloadDigest, destination: at } = released;
  const bound = receipt.destination;
  return (
    everyFieldDecided &&
    receipt.payloadDigest === payloadDigest &&
    receipt.audience === bound.audience &&
    BOUND.every((field) => bound[field] === at[field])
  );
}

/**
 * The one check every path from stored content to a context goes through. It computes the recipient's labels
 * after the read and, if they would be U and S while it holds discretionary egress, strips that egress. A released
 * copy at its exact destination and audience does not make the recipient S; it never clears U. `content` is the
 * labels of the copy being delivered; `access` is any sensitive grant the read itself resolves (a restricted
 * artifact reference). The enforcer
 * revokes, then commits `after.labels`, then returns the content; if either step fails it refuses the read.
 */
export function presentationCheck(
  recipient: ContextFacts,
  content: Labels,
  released?: ReleasedCopy,
  access: AccessGrants = { sensitive: [] },
): Presentation {
  const received =
    released !== undefined && releaseHonoured(released) ? { ...content, sensitive: false, sSources: [] } : content;
  const after = contextAfterReceive(recipient, received, access);
  const revoke = capabilitiesToRevoke(after);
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
