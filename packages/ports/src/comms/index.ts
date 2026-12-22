// The comms effect port: owner channel capability declaration, readiness, uncached boundary
// facts, destination-aware notice rendering with monotonic label joining, idempotent delivery,
// and observation-backed reconciliation probes.
// No imports: ports have no runtime dependencies.

/** Canonical SHA-256 digest (`sha256:` followed by 64 lowercase hex digits). */
export type Sha256Digest = `sha256:${string}`;

/** ASCII opaque identifier grammar matching `urn:factory:common:Id:1`. */
export const COMMS_ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;

/** Lowercase field and safe reason-code grammar matching `EffectDeclaration` code tokens. */
export const COMMS_REASON_CODE = /^[a-z][a-z0-9_]{0,63}$/;

/** Probe failure code grammar matching `urn:factory:effects:ProbeFailure:1`. */
export const COMMS_PROBE_FAILURE_CODE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Canonical SHA-256 digest grammar matching `urn:factory:common:Digest:1`. */
export const SHA256_DIGEST = /^sha256:[0-9a-f]{64}$/;

/** Canonical UTC instant grammar matching `urn:factory:common:Instant:1`. */
export const INSTANT_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Closed set of safe connector failure kinds; none carries content or credentials. */
export const COMMS_ERROR_KINDS = [
  "unsupported",
  "unavailable",
  "too_large",
  "audience_changed",
  "conflict",
  "uncertain",
] as const;

export type CommsErrorKind = (typeof COMMS_ERROR_KINDS)[number];

/** Additional binding-resolution failure codes supplied by the channel resolver. */
export const COMMS_RESOLVER_REASONS = ["no_binding", "connector_disabled"] as const;

export type CommsResolverReason = (typeof COMMS_RESOLVER_REASONS)[number];

/** Closed set of `DeskBody` discriminator tags carried inside a notice presentation. */
export const DESK_BODY_VARIANTS = [
  "notice",
  "question",
  "prompt",
  "response",
  "answer",
  "draft",
  "steer",
  "approval",
  "human_step",
  "report",
] as const;

export type CommsDeskBodyVariant = (typeof DESK_BODY_VARIANTS)[number];

export type CommsReach = "local" | "project_inert" | "project_active" | "outside";
export type CommsTier = "T0" | "T1" | "T2" | "T3";
export type CommsLiveFactName = "audience" | "triggers_executor" | "integrations" | "recipient_egress";

/** Structural mirror of `urn:factory:security:EffectDeclaration:1` for owner notice delivery. */
export interface CommsEffectDeclaration {
  readonly effectClass: "owner_notice";
  readonly reach_floor: CommsReach;
  readonly shipping: boolean;
  readonly caller_controlled: string[];
  readonly live_facts: CommsLiveFactName[];
  readonly triggers_executor: {
    readonly probe: string;
    readonly on_unknown: "project_active" | "outside";
  };
  readonly probe: string;
  readonly absenceAuthoritativeAfter: string;
  readonly tier: CommsTier;
}

/** Declared transport capabilities, plain-detail byte limit, and effect declaration of a comms connector. */
export interface CommsCapabilities {
  readonly port: "comms";
  readonly connectorId: string;
  readonly buttons: boolean;
  readonly threads: boolean;
  readonly richContent: boolean;
  readonly push: boolean;
  readonly maxBytes: number;
  readonly effect: CommsEffectDeclaration;
}

/** Readiness check outcome; `reason` is a safe ASCII code and never carries content or secrets. */
export type CommsHealth = { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

/** Content-free failure value for comms operations. */
export interface CommsError {
  readonly kind: CommsErrorKind;
  /** Optional safe code (`COMMS_REASON_CODE`), never user text or secret material. */
  readonly reason?: string;
}

/** Result shape matching kernel's `Result`, spelled out without runtime dependencies. */
export type CommsResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: CommsError };

/** An observed fact value, or `"unknown"` when the check timed out or could not be verified. */
export type CommsFact<T> = T | "unknown";

/** Structural mirror of a triggered execution or forwarding path for reach evaluation. */
export interface CommsTriggeredPath {
  readonly listedRunner: CommsFact<boolean>;
  readonly probeCurrent: CommsFact<boolean>;
  readonly destinationsInside: CommsFact<boolean>;
}

/**
 * Uncached live target facts matching the policy `LiveFacts` input without importing a domain.
 * Contains boundary and audience observations, never a connector-supplied `reach`.
 */
export interface CommsLiveFacts {
  readonly destination: CommsFact<"inside" | "outside">;
  readonly audience?: CommsFact<"project" | "wider">;
  readonly triggers_executor?: CommsFact<readonly CommsTriggeredPath[]>;
  readonly integrations?: CommsFact<readonly CommsTriggeredPath[]>;
  readonly recipient_egress?: CommsFact<boolean>;
  readonly reach?: never;
}

/** Scoped channel binding target inspected by `liveFacts(target)`. */
export interface CommsTarget {
  readonly projectId: string;
  readonly bindingId: string;
  readonly bindingRevision: string;
  readonly targetRef: string;
  readonly recipient: string;
}

/** Resolved destination matching `urn:factory:common:Destination:1`. */
export interface CommsDestination {
  readonly effectClass: string;
  readonly connectorInstanceId?: string;
  readonly targetRef: string;
  readonly audience: string;
  readonly reach: CommsReach;
  readonly shipping: boolean;
  readonly triggersExecutor: "yes" | "no" | "unknown";
  readonly factsRevision: string;
  readonly checkedAt: string;
}

/** Input label view accepting both mutable contract `Labels` and `readonly` source arrays. */
export interface CommsLabelsInput {
  readonly untrusted: boolean;
  readonly sensitive: boolean;
  readonly uSources: readonly string[];
  readonly sSources: readonly string[];
}

/** Monotonic integrity and confidentiality labels matching `urn:factory:common:Labels:1`. */
export interface CommsLabels {
  readonly untrusted: boolean;
  readonly sensitive: boolean;
  readonly uSources: string[];
  readonly sSources: string[];
}

/** Structural mirror of `urn:factory:common:Ref:1` for `Content` envelopes. */
export interface CommsRef {
  readonly projectId: string;
  readonly kind: string;
  readonly id: string;
  readonly revision?: string;
  readonly digest?: Sha256Digest;
  readonly schemaId: string;
  readonly labels: CommsLabelsInput;
  readonly provenanceRef: string;
  readonly released?: string;
}

/** Structural mirror of `Content<T, S>` from `contracts`. */
export interface CommsContent<T, S extends string = string> {
  readonly schemaId: S;
  readonly value:
    | { readonly variant: "inline"; readonly data: T }
    | { readonly variant: "ref"; readonly ref: CommsRef };
  readonly labels: CommsLabelsInput;
  readonly provenanceRef: string;
  readonly disclosureScopeRef: string;
  readonly released?: string;
}

/** Structural discriminator constraint on `DeskBody`. Callers bind `B` to `contracts`'s `DeskBody`. */
export interface CommsStructuredBody {
  readonly variant: CommsDeskBodyVariant;
}

/** Structured desk body paired with its complete plain-text fallback. */
export interface CommsPresentation<B extends CommsStructuredBody = CommsStructuredBody> {
  readonly structured: B;
  readonly plain: string;
}

/** One owner-bound notice to render for a channel destination. */
export interface CommsNotice<B extends CommsStructuredBody = CommsStructuredBody> {
  readonly recipient: string;
  readonly noticeKey: string;
  readonly entryId: string;
  readonly revision: string;
  readonly body: CommsContent<CommsPresentation<B>>;
}

/** Exact transport representation, media type, renderer revision, byte digest and joined labels. */
export interface RenderedNotice {
  readonly entryId: string;
  readonly revision: string;
  readonly targetRef: string;
  readonly audience: string;
  readonly contentType: string;
  readonly rendererRevision: string;
  readonly bytes: Uint8Array;
  readonly digest: Sha256Digest;
  readonly labels: CommsLabels;
  readonly provenanceRefs: readonly string[];
}

/** Input to `send(...)` for one keyed delivery step. */
export interface CommsSendInput {
  readonly recipient: string;
  readonly noticeKey: string;
  readonly stepKey: string;
  readonly rendered: RenderedNotice;
  readonly inputDigest: Sha256Digest;
}

/** Delivery reference returned by `send(...)`. */
export interface CommsSendReceipt {
  readonly deliveryRef: string;
}

/**
 * Fresh scoped observation supplied by the broker from the protected desk entry and destination
 * plan so a pull-only connector needs no database grant and never trusts a cached render.
 */
export type CommsProbeObservation =
  | {
      readonly status: "present";
      readonly bindingId: string;
      readonly bindingRevision: string;
      readonly targetRef: string;
      readonly recipient: string;
      readonly noticeKey: string;
      readonly stepKey: string;
      readonly entryId: string;
      readonly revision: string;
      readonly renderDigest: Sha256Digest;
      readonly inputDigest: Sha256Digest;
      readonly observedAt: string;
      readonly evidenceRef: string;
      readonly differenceRef?: string;
    }
  | {
      readonly status: "missing";
      readonly observedAt: string;
      readonly evidenceRef: string;
    }
  | {
      readonly status: "unreadable";
      readonly code: string;
      readonly retryable: boolean;
      readonly observationRef?: string;
    };

/** Input to `probe(...)` for reconciling or verifying actual target availability. */
export interface CommsProbeInput {
  readonly recipient: string;
  readonly noticeKey: string;
  readonly stepKey: string;
  readonly inputDigest: Sha256Digest;
  readonly observation: CommsProbeObservation;
}

/** Structural mirror of `urn:factory:effects:ProbeResult:1`. */
export type CommsProbeResult =
  | {
      readonly variant: "absent";
      readonly authoritative: boolean;
      readonly observedAt: string;
      readonly evidenceRef: string;
    }
  | {
      readonly variant: "present_matching";
      readonly targetRef: string;
      readonly evidenceRef: string;
    }
  | {
      readonly variant: "present_conflicting";
      readonly targetRef: string;
      readonly differenceRef: string;
    };

/** Structural mirror of `urn:factory:effects:ProbeFailure:1`. */
export interface CommsProbeFailure {
  readonly code: string;
  readonly retryable: boolean;
  readonly observationRef?: string;
}

/** Outcome of `probe(...)`: either a `ProbeResult` variant or a `ProbeFailure`. */
export type CommsProbeOutcome = CommsProbeResult | CommsProbeFailure;

/** Replaceable owner communication channel effect port. */
export interface Comms<B extends CommsStructuredBody = CommsStructuredBody> {
  capabilities(): CommsCapabilities;
  health(): Promise<CommsHealth>;
  liveFacts(target: CommsTarget): Promise<CommsResult<CommsLiveFacts>>;
  render(destination: CommsDestination, body: CommsNotice<B>, labels: CommsLabelsInput): CommsResult<RenderedNotice>;
  send(input: CommsSendInput): Promise<CommsResult<CommsSendReceipt>>;
  probe(input: CommsProbeInput): Promise<CommsProbeOutcome>;
}
