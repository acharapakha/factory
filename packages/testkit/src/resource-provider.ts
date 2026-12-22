import { validateHookSpec, validateId } from "@acharapakha/factory-contracts";
import type {
  AccessSlot,
  IssueAccessInput,
  IssuedAccess,
  RegisteredHookDeclaration,
  ResetInput,
  ResourceContext,
  ResourceHookInput,
  ResourceProbe,
  ResourceProvider,
  ResourceProviderCapabilities,
  ResourceProviderError,
  ResourceProviderResult,
  RevokeAccessInput,
  RevokedAccess,
  VerifiedReset,
} from "@acharapakha/factory-ports/resource-provider";

const HOOK: RegisteredHookDeclaration = {
  hookId: "resource.reset",
  acceptsArgs: (args) => Object.keys(args).length === 0,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Slot {
  minimum: number;
  lastLease?: { id: string; generation: number };
  access?: { ref: string; generation: number };
}

function positive(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function ok<T>(value: T): ResourceProviderResult<T> {
  return { ok: true, value };
}

function err(kind: ResourceProviderError["kind"]): ResourceProviderResult<never> {
  return { ok: false, error: { kind } };
}

export class FakeResourceProvider implements ResourceProvider {
  readonly #targets = new Map<string, { capacity: number; slots: Map<number, Slot> }>();
  #nextRef = 1;
  #resetCount = 0;
  #lostReply: { operation: "revoke" | "reset"; timing: "before_effect" | "after_effect" } | undefined;

  get resets(): number {
    return this.#resetCount;
  }

  registerTarget(ctx: ResourceContext, resourceId: string, capacity = 1): void {
    const key = this.#key(ctx, resourceId);
    if (!validateId(ctx.projectId) || !validateId(resourceId) || !positive(capacity) || this.#targets.has(key))
      throw new RangeError("invalid_resource_target");
    this.#targets.set(key, { capacity, slots: new Map() });
  }

  loseReply(operation: "revoke" | "reset", timing: "before_effect" | "after_effect"): void {
    this.#lostReply = { operation, timing };
  }

  /** Probe the live access state. The handle reference is synthetic and carries no credential. */
  use(ctx: ResourceContext, accessHandleRef: string): boolean {
    if (!validateId(ctx.projectId)) return false;
    for (const [key, target] of this.#targets) {
      if (!key.startsWith(`${ctx.projectId}/`)) continue;
      for (const slot of target.slots.values()) {
        if (slot.access?.ref === accessHandleRef && slot.access.generation >= slot.minimum) return true;
      }
    }
    return false;
  }

  capabilities(): ResourceProviderCapabilities {
    return {
      port: "resource-provider",
      connector: "fake-resource-provider",
      supportedKinds: ["test"],
      executionSite: "control",
      fencingMode: "generation_checked",
      registeredHooks: [{ ...HOOK }],
      supportsHealthCheck: true,
    };
  }

  async health(): ReturnType<ResourceProvider["health"]> {
    return { status: "ok" };
  }

  async setup(ctx: ResourceContext, input: ResourceHookInput): Promise<ResourceProviderResult<void>> {
    return this.#checkHook(ctx, input);
  }

  async checkHealth(ctx: ResourceContext, input: ResourceHookInput): Promise<ResourceProviderResult<ResourceProbe>> {
    const check = this.#checkHook(ctx, input);
    return check.ok ? ok({ healthy: true }) : check;
  }

  async teardown(ctx: ResourceContext, input: ResourceHookInput): Promise<ResourceProviderResult<void>> {
    return this.#checkHook(ctx, input);
  }

  async issueAccess(ctx: ResourceContext, input: IssueAccessInput): Promise<ResourceProviderResult<IssuedAccess>> {
    const location = this.#target(ctx, input);
    if (!location.ok) return location;
    const { holder, leaseGeneration } = input;
    if (!positive(leaseGeneration) || !validateId(holder?.itemId) || !validateId(holder?.assignmentId))
      return err("invalid_input");
    if (holder.kind === "run") {
      if (!validateId(holder.runId) || !validateId(holder.attemptId) || !positive(holder.fenceGeneration))
        return err("invalid_input");
    } else if (holder.kind !== "workflow" || !validateId(holder.verificationRef)) {
      return err("invalid_input");
    }
    const { slots } = location.value;
    const slot = slots.get(input.slotIndex) ?? { minimum: 1 };
    if (leaseGeneration < slot.minimum || slot.access !== undefined) return err("attempt_superseded");
    const ref = `access-${this.#nextRef++}`;
    slot.lastLease = { id: input.leaseId, generation: leaseGeneration };
    slot.access = { ref, generation: leaseGeneration };
    slots.set(input.slotIndex, slot);
    return ok({ accessHandleRef: ref, enforcedMinGeneration: slot.minimum });
  }

  async revokeAccess(ctx: ResourceContext, input: RevokeAccessInput): Promise<ResourceProviderResult<RevokedAccess>> {
    const result = this.#revocationSlot(ctx, input);
    if (!result.ok) return result;
    if (this.#lost("revoke", "before_effect")) return err("io");
    const slot = result.value;
    slot.minimum = Math.max(slot.minimum, input.minimumGeneration);
    delete slot.access;
    if (this.#lost("revoke", "after_effect")) return err("io");
    return ok({ revoked: true, enforcedMinGeneration: slot.minimum });
  }

  async reset(ctx: ResourceContext, input: ResetInput): Promise<ResourceProviderResult<VerifiedReset>> {
    if (
      !(input.signal instanceof AbortSignal) ||
      typeof input.resetAttemptId !== "string" ||
      !UUID.test(input.resetAttemptId)
    )
      return err("invalid_input");
    if (input.signal.aborted) return err("timeout");
    const hook = this.#checkHook(ctx, input);
    if (!hook.ok) return hook;
    const found = this.#revocationSlot(ctx, input);
    if (!found.ok) return found;
    if (found.value.access !== undefined || found.value.minimum < input.minimumGeneration)
      return err("revocation_failed");
    if (this.#lost("reset", "before_effect")) return err("io");
    this.#resetCount++;
    if (this.#lost("reset", "after_effect")) return err("io");
    // A fake has no hook output. The digest is the digest of empty bytes.
    return ok({
      verified: true,
      accessRevoked: true,
      enforcedMinGeneration: found.value.minimum,
      summaryDigest: "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    });
  }

  #key(ctx: ResourceContext, id: string): string {
    return `${ctx.projectId}/${id}`;
  }

  #target(ctx: ResourceContext, input: AccessSlot) {
    if (
      !validateId(ctx.projectId) ||
      !validateId(input.resourceId) ||
      !validateId(input.leaseId) ||
      !Number.isSafeInteger(input.slotIndex) ||
      input.slotIndex < 0
    )
      return err("invalid_input");
    const target = this.#targets.get(this.#key(ctx, input.resourceId));
    if (target === undefined) return err("not_found");
    return input.slotIndex < target.capacity ? ok(target) : err("invalid_input");
  }

  #revocationSlot(ctx: ResourceContext, input: RevokeAccessInput): ResourceProviderResult<Slot> {
    const target = this.#target(ctx, input);
    if (!target.ok) return target;
    if (
      !positive(input.revokedGeneration) ||
      !positive(input.minimumGeneration) ||
      input.minimumGeneration <= input.revokedGeneration
    )
      return err("invalid_input");
    const slot = target.value.slots.get(input.slotIndex);
    if (
      slot === undefined ||
      slot.lastLease?.id !== input.leaseId ||
      input.revokedGeneration !== slot.lastLease.generation
    )
      return err("attempt_superseded");
    return ok(slot);
  }

  #checkHook(ctx: ResourceContext, { resourceId, hookSpec }: ResourceHookInput): ResourceProviderResult<void> {
    if (
      !validateId(ctx.projectId) ||
      !validateId(resourceId) ||
      !validateHookSpec(hookSpec) ||
      hookSpec.hookId !== HOOK.hookId ||
      !HOOK.acceptsArgs(hookSpec.args ?? {})
    )
      return err("invalid_input");
    return this.#targets.has(this.#key(ctx, resourceId)) && this.#targets.has(this.#key(ctx, hookSpec.targetRef))
      ? ok(undefined)
      : err("not_found");
  }

  #lost(operation: "revoke" | "reset", timing: "before_effect" | "after_effect"): boolean {
    if (this.#lostReply?.operation !== operation || this.#lostReply.timing !== timing) return false;
    this.#lostReply = undefined;
    return true;
  }
}
