import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type {
  IssueAccessInput,
  ResetInput,
  ResourceContext,
  ResourceHook,
  ResourceHookInput,
  ResourceProvider,
  ResourceProviderError,
  ResourceProviderResult,
  RevokeAccessInput,
  RevokedAccess,
} from "./index.ts";

export type ResourceReplyFault = "revoke" | "reset";
export type ResourceReplyTiming = "before_effect" | "after_effect";

/** An isolated, provisioned target, with an independent probe of actual holder access and reset effects. */
export interface ConformanceResourceProvider<H extends ResourceHook = ResourceHook> {
  provider: ResourceProvider<H>;
  readonly projectId: string;
  readonly otherProjectId: string;
  readonly resourceId: string;
  readonly foreignResourceId: string;
  readonly hookSpec: H;
  use(ctx: ResourceContext, accessHandleRef: string): Promise<boolean>;
  loseReply(operation: ResourceReplyFault, timing: ResourceReplyTiming): void;
  resets(): number;
}

export type OpenResourceProvider<H extends ResourceHook = ResourceHook> = () => Promise<ConformanceResourceProvider<H>>;

function value<T>(result: ResourceProviderResult<T>): T {
  assert.ok(result.ok, "the provider should accept the operation");
  return result.value;
}

function refuses(result: ResourceProviderResult<unknown>, ...kinds: ResourceProviderError["kind"][]): void {
  assert.equal(result.ok, false);
  assert.ok(kinds.includes(result.error.kind), `expected ${kinds.join(" or ")}, received ${result.error.kind}`);
}

const STALE_ACCESS = ["attempt_superseded", "revocation_failed", "not_found", "invalid_input"] as const;

function checkRepeat(result: ResourceProviderResult<RevokedAccess>, input: RevokeAccessInput) {
  if (!result.ok) return refuses(result, ...STALE_ACCESS);
  assert.equal(result.value.revoked, true);
  assert.ok(Number.isSafeInteger(result.value.enforcedMinGeneration));
  assert.ok(result.value.enforcedMinGeneration >= input.minimumGeneration);
}

function access(resourceId: string): IssueAccessInput {
  return {
    resourceId,
    slotIndex: 0,
    leaseId: "lease-1",
    leaseGeneration: 1,
    holder: {
      kind: "run",
      itemId: "item-1",
      assignmentId: "assignment-1",
      runId: "run-1",
      attemptId: "attempt-1",
      fenceGeneration: 1,
    },
  };
}

function revoke(input: IssueAccessInput): RevokeAccessInput {
  return {
    resourceId: input.resourceId,
    slotIndex: input.slotIndex,
    leaseId: input.leaseId,
    revokedGeneration: input.leaseGeneration,
    minimumGeneration: input.leaseGeneration + 1,
  };
}

function reset<H extends ResourceHook>(
  input: RevokeAccessInput,
  hookSpec: H,
  signal = new AbortController().signal,
): ResetInput<H> {
  return { ...input, hookSpec, signal, resetAttemptId: "10000000-0000-4000-8000-000000000001" };
}

/** The cases are available individually so a faulty connector can be run against the rule it breaks. */
export function resourceProviderCases<H extends ResourceHook>(open: OpenResourceProvider<H>) {
  const cases: { name: string; run: () => Promise<void> }[] = [];
  function add(
    name: string,
    run: (fixture: ConformanceResourceProvider<H>, ctx: ResourceContext, input: IssueAccessInput) => Promise<void>,
  ) {
    cases.push({
      name,
      async run() {
        const fixture = await open();
        await run(fixture, { projectId: fixture.projectId }, access(fixture.resourceId));
      },
    });
  }

  // Why: registration requires explicit control-side fencing and a declaration of the hook it will run.
  add("declares control-side fencing and registered hooks", async ({ provider, hookSpec }) => {
    const caps = provider.capabilities();
    assert.equal(caps.port, "resource-provider");
    assert.ok(caps.connector.length > 0);
    assert.ok(caps.supportedKinds.length > 0);
    assert.equal(caps.executionSite, "control");
    assert.ok(caps.fencingMode === "token_revocation" || caps.fencingMode === "generation_checked");
    assert.equal(caps.registeredHooks.filter(({ hookId }) => hookId === hookSpec.hookId).length, 1);
    assert.equal(caps.supportsHealthCheck, provider.checkHealth !== undefined);
  });

  // Why: a provisioned test connector must report that it can serve calls.
  add("checks live health", async ({ provider }) => {
    assert.deepEqual(await provider.health(), { status: "ok" });
  });

  // Why: metadata alone cannot prove that a newly issued handle can act or is tenant-scoped.
  add("binds access to the project and slot", async (f, ctx, input) => {
    const issued = value(await f.provider.issueAccess(ctx, input));
    assert.ok(issued.accessHandleRef.length > 0);
    assert.ok(
      Number.isSafeInteger(issued.enforcedMinGeneration) && issued.enforcedMinGeneration <= input.leaseGeneration,
    );
    assert.equal(await f.use(ctx, issued.accessHandleRef), true);
    const other = { projectId: f.otherProjectId };
    assert.equal(await f.use(other, issued.accessHandleRef), false);
    refuses(await f.provider.revokeAccess(other, revoke(input)), "not_found");
    refuses(
      await f.provider.issueAccess(ctx, { ...input, leaseId: "lease-2", leaseGeneration: 2 }),
      "attempt_superseded",
      "invalid_input",
    );
    assert.equal(await f.use(ctx, issued.accessHandleRef), true);
    assert.equal((await f.provider.issueAccess(ctx, { ...input, resourceId: f.foreignResourceId })).ok, false);
    assert.equal(await f.use(ctx, issued.accessHandleRef), true);
  });

  async function checkHooks(
    f: ConformanceResourceProvider<H>,
    ctx: ResourceContext,
    input: IssueAccessInput,
    ...invalid: ResourceHookInput<H>[]
  ) {
    value(await f.provider.issueAccess(ctx, input));
    const revoked = revoke(input);
    value(await f.provider.revokeAccess(ctx, revoked));
    for (const bad of invalid) {
      for (const result of [
        f.provider.setup?.(ctx, bad),
        f.provider.checkHealth?.(ctx, bad),
        f.provider.teardown?.(ctx, bad),
      ]) {
        if (result !== undefined) assert.equal((await result).ok, false);
      }
      assert.equal(
        (await f.provider.reset(ctx, { ...reset(revoked, bad.hookSpec), resourceId: bad.resourceId })).ok,
        false,
      );
    }
    assert.equal(f.resets(), 0);
  }

  // Why: an unknown hook must never reach even an optional execution entry point.
  add("refuses undeclared hooks", async (f, ctx, input) => {
    await checkHooks(f, ctx, input, { resourceId: f.resourceId, hookSpec: { ...f.hookSpec, hookId: "undeclared" } });
  });

  // Why: a registered hook name does not authorize another project's target.
  add("refuses hooks on foreign targets", async (f, ctx, input) => {
    await checkHooks(
      f,
      ctx,
      input,
      {
        resourceId: f.resourceId,
        hookSpec: { ...f.hookSpec, targetRef: f.foreignResourceId },
      },
      { resourceId: f.foreignResourceId, hookSpec: f.hookSpec },
    );
  });

  // Why: registration must be able to validate hook arguments before any hook executes.
  add("validates declared arguments without executing a hook", async (f) => {
    const declaration = f.provider.capabilities().registeredHooks.find(({ hookId }) => hookId === f.hookSpec.hookId);
    assert.ok(declaration);
    assert.equal(declaration.acceptsArgs(f.hookSpec.args ?? {}), true);
    assert.equal(declaration.acceptsArgs({ projectId: f.otherProjectId }), false);
    assert.equal(f.resets(), 0);
  });

  // Why: a matching project and hook name still require valid, declared arguments at execution.
  add("refuses undeclared hook arguments", async (f, ctx, input) => {
    const hookSpec = { ...f.hookSpec, args: { projectId: f.otherProjectId } };
    await checkHooks(f, ctx, input, { resourceId: f.resourceId, hookSpec });
  });

  // Why: malformed revocation input must leave the existing holder and slot untouched.
  add("rejects a revocation that does not advance the fence", async (f, ctx, input) => {
    const issued = value(await f.provider.issueAccess(ctx, input));
    const revoked = revoke(input);
    assert.equal(
      (await f.provider.revokeAccess(ctx, { ...revoked, minimumGeneration: revoked.revokedGeneration })).ok,
      false,
    );
    assert.equal(await f.use(ctx, issued.accessHandleRef), true);
  });

  // Why: a reset must name the actual fenced attempt before it can affect the resource.
  add("refuses a reset with a malformed attempt ID", async (f, ctx, input) => {
    value(await f.provider.issueAccess(ctx, input));
    const revoked = revoke(input);
    value(await f.provider.revokeAccess(ctx, revoked));
    assert.equal((await f.provider.reset(ctx, { ...reset(revoked, f.hookSpec), resetAttemptId: "invalid" })).ok, false);
    assert.equal(f.resets(), 0);
  });

  // Why: reset before revocation could leave the old live writer mutating a supposedly clean slot.
  add("refuses reset before revocation", async (f, ctx, input) => {
    const old = value(await f.provider.issueAccess(ctx, input));
    assert.equal((await f.provider.reset(ctx, reset(revoke(input), f.hookSpec))).ok, false);
    assert.equal(f.resets(), 0);
    assert.equal(await f.use(ctx, old.accessHandleRef), true);
  });

  // Why: old access must stop at revocation and remain stopped after the replacement starts using the slot.
  add("denies the old holder immediately and after reassignment", async (f, ctx, input) => {
    const old = value(await f.provider.issueAccess(ctx, input));
    const revoked = revoke(input);
    const proof = value(await f.provider.revokeAccess(ctx, revoked));
    assert.equal(proof.revoked, true);
    assert.ok(
      Number.isSafeInteger(proof.enforcedMinGeneration) && proof.enforcedMinGeneration >= revoked.minimumGeneration,
    );
    assert.equal(await f.use(ctx, old.accessHandleRef), false);
    value(await f.provider.reset(ctx, reset(revoked, f.hookSpec)));
    const next = { ...input, leaseId: "lease-2", leaseGeneration: 2 };
    const replacement = value(await f.provider.issueAccess(ctx, next));
    assert.equal(await f.use(ctx, replacement.accessHandleRef), true);
    assert.equal(await f.use(ctx, old.accessHandleRef), false);
    // A repeat may confirm the existing fence, but it cannot fence out the current holder.
    const replay = await f.provider.revokeAccess(ctx, revoked);
    checkRepeat(replay, revoked);
    if (replay.ok) assert.ok(replay.value.enforcedMinGeneration <= next.leaseGeneration);
    assert.equal(await f.use(ctx, old.accessHandleRef), false);
    assert.equal(await f.use(ctx, replacement.accessHandleRef), true);
    const second = { ...revoke(next), minimumGeneration: 4 };
    for (const stale of [
      { ...revoked, minimumGeneration: 3 },
      { ...second, revokedGeneration: 1 },
      { ...second, revokedGeneration: 3 },
    ]) {
      refuses(await f.provider.revokeAccess(ctx, stale), ...STALE_ACCESS);
      assert.equal(await f.use(ctx, replacement.accessHandleRef), true);
    }
    refuses(await f.provider.reset(ctx, reset(revoked, f.hookSpec)), ...STALE_ACCESS, "reset_failed");
    assert.equal(f.resets(), 1);
    assert.equal(await f.use(ctx, replacement.accessHandleRef), true);
    const proof2 = value(await f.provider.revokeAccess(ctx, second));
    assert.equal(proof2.revoked, true);
    assert.ok(proof2.enforcedMinGeneration >= second.minimumGeneration);
    assert.equal(await f.use(ctx, replacement.accessHandleRef), false);
    refuses(
      await f.provider.issueAccess(ctx, { ...next, leaseId: "lease-3", leaseGeneration: 3 }),
      "attempt_superseded",
      "invalid_input",
    );
    assert.equal(f.resets(), 1);
  });

  // Why: a disconnected holder must not recover access by replaying issue after its generation is revoked.
  add("rejects stale access issuance", async (f, ctx, input) => {
    value(await f.provider.issueAccess(ctx, input));
    value(await f.provider.revokeAccess(ctx, revoke(input)));
    assert.equal((await f.provider.issueAccess(ctx, input)).ok, false);
  });

  // Why: reset evidence must prove both operations at the requested fence boundary.
  add("rejects weak reset evidence", async (f, ctx, input) => {
    value(await f.provider.issueAccess(ctx, input));
    const revoked = revoke(input);
    value(await f.provider.revokeAccess(ctx, revoked));
    assert.equal((await f.provider.reset(ctx, reset({ ...revoked, minimumGeneration: 3 }, f.hookSpec))).ok, false);
    const proof = value(await f.provider.reset(ctx, reset(revoked, f.hookSpec)));
    assert.equal(proof.verified, true);
    assert.equal(proof.accessRevoked, true);
    assert.ok(
      Number.isSafeInteger(proof.enforcedMinGeneration) && proof.enforcedMinGeneration >= revoked.minimumGeneration,
    );
    assert.match(proof.summaryDigest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(f.resets(), 1);
  });

  // Why: a reset at its abort boundary cannot run or provide a clean-state proof.
  add("refuses an aborted reset", async (f, ctx, input) => {
    value(await f.provider.issueAccess(ctx, input));
    const revoked = revoke(input);
    value(await f.provider.revokeAccess(ctx, revoked));
    refuses(await f.provider.reset(ctx, reset(revoked, f.hookSpec, AbortSignal.abort())), "timeout");
    assert.equal(f.resets(), 0);
  });

  // Why: a lost reply is ambiguous. The probe distinguishes the outcomes and a retry cannot restore access.
  add("distinguishes lost revocation replies", async (f, ctx, input) => {
    const first = value(await f.provider.issueAccess(ctx, input));
    const revoked = revoke(input);
    f.loseReply("revoke", "before_effect");
    refuses(await f.provider.revokeAccess(ctx, revoked), "io");
    assert.equal(await f.use(ctx, first.accessHandleRef), true);
    assert.equal((await f.provider.reset(ctx, reset(revoked, f.hookSpec))).ok, false);
    f.loseReply("revoke", "after_effect");
    refuses(await f.provider.revokeAccess(ctx, revoked), "io");
    assert.equal(await f.use(ctx, first.accessHandleRef), false);
    checkRepeat(await f.provider.revokeAccess(ctx, revoked), revoked);
    assert.equal(await f.use(ctx, first.accessHandleRef), false);
  });

  // Why: either side of the reset commit may lose its reply, and neither error is a clean-state proof.
  for (const timing of ["before_effect", "after_effect"] as const) {
    add(`distinguishes lost reset replies (${timing})`, async (f, ctx, input) => {
      const old = value(await f.provider.issueAccess(ctx, input));
      const revoked = revoke(input);
      value(await f.provider.revokeAccess(ctx, revoked));
      f.loseReply("reset", timing);
      refuses(await f.provider.reset(ctx, reset(revoked, f.hookSpec)), "io");
      assert.equal(f.resets(), timing === "before_effect" ? 0 : 1);
      assert.equal(await f.use(ctx, old.accessHandleRef), false);
    });
  }
  return cases;
}

export function resourceProviderConformance<H extends ResourceHook>(
  label: string,
  open: OpenResourceProvider<H>,
): void {
  describe(`resource-provider conformance: ${label}`, () => {
    for (const { name, run } of resourceProviderCases(open)) test(name, run);
  });
}
