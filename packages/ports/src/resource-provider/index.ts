// Access fencing is enforced at the resource, including for a disconnected holder.

export interface ResourceContext {
  readonly projectId: string;
}

export type ResourceProviderError = {
  readonly kind:
    | "not_found"
    | "invalid_input"
    | "attempt_superseded"
    | "revocation_failed"
    | "reset_failed"
    | "timeout"
    | "unavailable"
    | "io";
};

export type ResourceProviderResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ResourceProviderError };

export type ResourceHealth = { readonly status: "ok" } | { readonly status: "unavailable"; readonly reason: string };

export interface RegisteredHookDeclaration {
  readonly hookId: string;
  /** Checks the hook-specific closed argument definition without executing the hook. */
  acceptsArgs(args: Readonly<Record<string, string>>): boolean;
}

export interface ResourceProviderCapabilities {
  readonly port: "resource-provider";
  readonly connector: string;
  readonly supportedKinds: readonly string[];
  readonly executionSite: "control" | "host";
  readonly fencingMode: "token_revocation" | "generation_checked";
  readonly registeredHooks: readonly RegisteredHookDeclaration[];
  readonly supportsHealthCheck: boolean;
}

/** The hook reference fields the port needs. Callers bind the full wire value. */
export interface ResourceHook {
  readonly hookId: string;
  readonly executionSite: "control";
  readonly targetRef: string;
  readonly args?: Readonly<Record<string, string>>;
}

export interface ResourceHookInput<H extends ResourceHook = ResourceHook> {
  readonly resourceId: string;
  readonly hookSpec: H;
}

export type AccessHolder = {
  readonly itemId: string;
  readonly assignmentId: string;
} & (
  | { readonly kind: "run"; readonly runId: string; readonly attemptId: string; readonly fenceGeneration: number }
  | { readonly kind: "workflow"; readonly verificationRef: string }
);

export interface AccessSlot {
  readonly resourceId: string;
  readonly slotIndex: number;
  readonly leaseId: string;
}

export interface IssueAccessInput extends AccessSlot {
  readonly leaseGeneration: number;
  readonly holder: AccessHolder;
}

export interface IssuedAccess {
  /** An opaque, non-secret reference to access. It carries no credential. */
  readonly accessHandleRef: string;
  readonly enforcedMinGeneration: number;
}

export interface RevokeAccessInput extends AccessSlot {
  readonly revokedGeneration: number;
  /** Must be strictly greater than revokedGeneration. */
  readonly minimumGeneration: number;
}

export interface RevokedAccess {
  readonly revoked: true;
  readonly enforcedMinGeneration: number;
}

export interface ResetInput<H extends ResourceHook = ResourceHook> extends RevokeAccessInput, ResourceHookInput<H> {
  readonly resetAttemptId: string;
  /** The caller sets its deadline. A reset that is aborted cannot report verified success. */
  readonly signal: AbortSignal;
}

export interface VerifiedReset {
  readonly verified: true;
  readonly accessRevoked: true;
  readonly enforcedMinGeneration: number;
  readonly summaryDigest: `sha256:${string}`;
}

export type ResourceProbe = { readonly healthy: true } | { readonly healthy: false; readonly reason: string };

/**
 * Hook calls are control-side and require a registered hook and a project-owned target.
 * The caller authorizes the hook before use. Errors and diagnostic reasons carry no input or credentials.
 * A lost revocation or reset reply returns `io` even if the operation took effect.
 */
export interface ResourceProvider<H extends ResourceHook = ResourceHook> {
  capabilities(): ResourceProviderCapabilities;
  health(): Promise<ResourceHealth>;
  setup?(ctx: ResourceContext, input: ResourceHookInput<H>): Promise<ResourceProviderResult<void>>;
  /** Only one holder may use a slot. Issuance below its enforced minimum is refused. */
  issueAccess(ctx: ResourceContext, input: IssueAccessInput): Promise<ResourceProviderResult<IssuedAccess>>;
  /**
   * Success proves the old handle can no longer act and the enforced minimum meets the requested fence.
   * A repeat may confirm an existing fence. A stale call must leave the current holder untouched.
   * A resource outside the project returns `not_found`.
   */
  revokeAccess(ctx: ResourceContext, input: RevokeAccessInput): Promise<ResourceProviderResult<RevokedAccess>>;
  /**
   * Never run a reset on a live slot. An already aborted signal returns `timeout` without running the hook.
   * Success proves revocation and clean state for this attempt. The enforced minimum and absence of live
   * access can prove revocation. After an ambiguous reply the slot stays fenced.
   */
  reset(ctx: ResourceContext, input: ResetInput<H>): Promise<ResourceProviderResult<VerifiedReset>>;
  checkHealth?(ctx: ResourceContext, input: ResourceHookInput<H>): Promise<ResourceProviderResult<ResourceProbe>>;
  teardown?(ctx: ResourceContext, input: ResourceHookInput<H>): Promise<ResourceProviderResult<void>>;
}
