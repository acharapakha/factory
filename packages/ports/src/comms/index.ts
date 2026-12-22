// The comms port: delivers one owner notice through one channel binding.
// The caller holds the durable operation and hands all of it to `send` and to `probe`, so a connector
// remembers nothing between calls and a restart changes no answer.
// No imports: ports have no runtime dependencies. Wire values are spelled out structurally, except the
// notice body, which is a slot the feature and each connector bind to the generated contract type.

/** A SHA-256 digest: `sha256:` and 64 lower-case hex digits. */
export type CommsDigest = `sha256:${string}`;

/** A code that names a cause and carries no content. */
export const COMMS_REASON_CODE = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Why a call failed.
 * - `unsupported`: the notice or destination is not one this channel can carry.
 * - `unavailable`: the binding is disabled or could not be read.
 * - `too_large`: the complete plain text exceeds `maxBytes`. It is never cut.
 * - `audience_changed`: the recipient or a boundary fact is not proven safe.
 * - `conflict`: a value differs from the pinned operation or from the binding.
 * - `uncertain`: the notice may have been sent. Only a probe settles it.
 *
 * Every kind except `uncertain` says that this call sent nothing.
 */
export const COMMS_ERROR_KINDS = [
  "unsupported",
  "unavailable",
  "too_large",
  "audience_changed",
  "conflict",
  "uncertain",
] as const;

/** A failure without content: `reason` matches {@link COMMS_REASON_CODE}. */
export interface CommsError {
  readonly kind: (typeof COMMS_ERROR_KINDS)[number];
  readonly reason: string;
}

/** The same shape as kernel's `Result`; ports have no runtime dependencies, so it is spelled out here. */
export type CommsResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: CommsError };

export type CommsReach = "local" | "project_inert" | "project_active" | "outside";

/** What a connector declares for owner notices, in the shape of the contract's `EffectDeclaration`. */
export interface CommsEffectDeclaration {
  readonly effectClass: "owner_notice";
  readonly tier: "T0" | "T1" | "T2" | "T3";
  readonly reach_floor: CommsReach;
  readonly shipping: boolean;
  readonly caller_controlled: string[];
  readonly live_facts: string[];
  readonly triggers_executor: { readonly probe: string; readonly on_unknown: "project_active" | "outside" };
  readonly probe: string;
  readonly absenceAuthoritativeAfter: string;
}

/** What the channel can show. A flag that is false means the caller relies on the plain text instead. */
export interface CommsCapabilities {
  readonly port: "comms";
  /** The connector's unit name. */
  readonly connectorId: string;
  readonly buttons: boolean;
  readonly threads: boolean;
  readonly richContent: boolean;
  readonly push: boolean;
  /** The most UTF-8 bytes of plain text one notice may have. */
  readonly maxBytes: number;
  readonly effect: CommsEffectDeclaration;
}

/** Whether a notice could be sent now. `reason` matches {@link COMMS_REASON_CODE}. */
export type CommsHealth = { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

/** One revision of one channel binding, and the owner it reaches. */
export interface CommsTarget {
  readonly projectId: string;
  readonly bindingId: string;
  readonly bindingRevision: string;
  readonly targetRef: string;
  readonly recipient: string;
}

/** An observed value, or `unknown` when it could not be read. */
export type CommsFact<T> = T | "unknown";

/** One path a delivery triggers, forwarding included. */
export interface CommsTriggeredPath {
  readonly listedRunner: CommsFact<boolean>;
  readonly probeCurrent: CommsFact<boolean>;
  readonly destinationsInside: CommsFact<boolean>;
}

/** What was observed about a target just now. Policy computes reach from it; a connector never does. */
export interface CommsLiveFacts {
  readonly destination: CommsFact<"inside" | "outside">;
  readonly audience: CommsFact<"project" | "wider">;
  /** Empty when a delivery triggers nothing. */
  readonly triggers_executor: CommsFact<readonly CommsTriggeredPath[]>;
  /** Whether the recipient's context can send content on. */
  readonly recipient_egress: CommsFact<boolean>;
}

/** The destination policy approved, in the shape of the contract's `Destination`. */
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

/** Integrity and confidentiality labels with their sources, in the shape of the contract's `Labels`. */
export interface CommsLabels {
  readonly untrusted: boolean;
  readonly sensitive: boolean;
  readonly uSources: string[];
  readonly sSources: string[];
}

/** One desk entry revision to announce. */
export interface CommsNotice<Body> {
  readonly recipient: string;
  readonly noticeKey: string;
  readonly entryId: string;
  readonly entryRevision: string;
  /** The structured content in its labelled envelope. */
  readonly body: Body;
  /** The complete plain-text equivalent of the body. */
  readonly plain: string;
}

/** The exact bytes to send, bound to what they are for and to every label they carry. */
export interface RenderedNotice {
  readonly target: CommsTarget;
  readonly noticeKey: string;
  readonly entryId: string;
  readonly entryRevision: string;
  readonly contentType: string;
  readonly rendererRevision: string;
  readonly bytes: Uint8Array;
  readonly labels: CommsLabels;
  readonly provenanceRefs: readonly string[];
  /** Covers every other field, so changed labels are as visible as changed bytes. */
  readonly digest: CommsDigest;
}

/** One delivery as the caller pinned it before the first send. It never changes afterwards. */
export interface CommsOperation {
  readonly target: CommsTarget;
  readonly noticeKey: string;
  readonly stepKey: string;
  readonly entryId: string;
  readonly entryRevision: string;
  readonly inputDigest: CommsDigest;
  /** The `digest` of the {@link RenderedNotice}. */
  readonly renderDigest: CommsDigest;
}

/** What the caller just read at the target. `operation` is what was found there, not what was planned. */
export type CommsObservation =
  | {
      readonly status: "present";
      readonly operation: CommsOperation;
      readonly evidenceRef: string;
    }
  | { readonly status: "missing"; readonly observedAt: string; readonly evidenceRef: string }
  | {
      readonly status: "unreadable";
      readonly code: string;
      readonly retryable: boolean;
      readonly observationRef?: string;
    };

/** The contract's `ProbeResult`, or its `ProbeFailure` when nothing could be established. */
export type CommsProbeOutcome =
  | {
      readonly variant: "absent";
      readonly authoritative: boolean;
      readonly observedAt: string;
      readonly evidenceRef: string;
    }
  | { readonly variant: "present_matching"; readonly targetRef: string; readonly evidenceRef: string }
  | { readonly variant: "present_conflicting"; readonly targetRef: string; readonly differenceRef: string }
  | { readonly code: string; readonly retryable: boolean; readonly observationRef?: string };

/** One channel binding. */
export interface Comms<Body> {
  capabilities(): CommsCapabilities;
  health(): Promise<CommsHealth>;
  /** Observes the target now. Refuses a target that is not this binding; reports unsafe facts as they are. */
  liveFacts(target: CommsTarget): Promise<CommsResult<CommsLiveFacts>>;
  /**
   * Builds the bytes for an inert destination of this binding. `labels` covers the plain text and is joined
   * with the body's own: labels, sources and provenance are only ever added. The bytes never hold text labelled
   * untrusted or sensitive, since a channel may show them unasked.
   */
  render(destination: CommsDestination, notice: CommsNotice<Body>, labels: CommsLabels): CommsResult<RenderedNotice>;
  /**
   * Observes the binding again, then sends only if every fact is proven safe and `rendered` is what `operation`
   * pinned. The reference depends on the whole operation: the same operation gives the same reference and
   * one delivery. After `uncertain`, probe; sending again does not settle it.
   */
  send(operation: CommsOperation, rendered: RenderedNotice): Promise<CommsResult<{ readonly deliveryRef: string }>>;
  /**
   * Compares a fresh observation with the pinned operation. `present_matching` needs every field equal and carries
   * the reference `send` gives. An observation that failed, or a binding that is no longer safe, is a failure
   * and never an absence.
   */
  probe(operation: CommsOperation, observation: CommsObservation): Promise<CommsProbeOutcome>;
}
