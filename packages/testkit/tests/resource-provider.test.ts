import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { HookSpec } from "@acharapakha/factory-contracts";
import type { IssueAccessInput } from "@acharapakha/factory-ports/resource-provider";
import {
  type OpenResourceProvider,
  resourceProviderCases,
  resourceProviderConformance,
} from "@acharapakha/factory-ports/resource-provider/conformance";
import { aHookSpec, aLeaseStatus, aLogicalTurn, aResourceStatus, FakeResourceProvider } from "../src/index.ts";

const projectId = aLogicalTurn().projectId;
const otherProjectId = aLogicalTurn({ projectId: "other-project" }).projectId;
const resourceId = "resource-1";
const hookSpec = aHookSpec({ targetRef: resourceId });

const open: OpenResourceProvider<HookSpec> = async () => {
  const fake = new FakeResourceProvider();
  fake.registerTarget({ projectId }, resourceId);
  fake.registerTarget({ projectId: otherProjectId }, "foreign-resource");
  return {
    provider: fake,
    projectId,
    otherProjectId,
    resourceId,
    foreignResourceId: "foreign-resource",
    hookSpec,
    use: async (ctx, ref) => fake.use(ctx, ref),
    loseReply: (operation, when) => fake.loseReply(operation, when),
    resets: () => fake.resets,
  };
};

resourceProviderConformance("fake resource provider", open);

type Fixture = Awaited<ReturnType<typeof open>>;

function trackAccess({ provider }: Fixture) {
  const issue = provider.issueAccess.bind(provider);
  let current: IssueAccessInput | undefined;
  provider.issueAccess = async (ctx, input) => {
    const result = await issue(ctx, input);
    if (result.ok) current = input;
    return result;
  };
  return () => {
    if (!current) throw new Error("no access issued");
    return current;
  };
}

function reportResetFailure({ provider }: Fixture) {
  const reset = provider.reset.bind(provider);
  provider.reset = async (ctx, input) => {
    const result = await reset(ctx, input);
    return !result.ok && (result.error.kind === "io" || result.error.kind === "timeout")
      ? { ok: false, error: { kind: "reset_failed" } }
      : result;
  };
}

// Why: the minimum fence can prove revocation without a history of prior lease IDs.
function generationFence({ provider, use }: Fixture) {
  const issue = provider.issueAccess.bind(provider);
  const revoke = provider.revokeAccess.bind(provider);
  let handle: string | undefined;
  let minimum = 1;
  provider.issueAccess = async (ctx, input) => {
    const result = await issue(ctx, input);
    if (result.ok) handle = result.value.accessHandleRef;
    return result;
  };
  provider.revokeAccess = async (ctx, input) => {
    const result = await revoke(ctx, input);
    if (result.ok) minimum = result.value.enforcedMinGeneration;
    return result;
  };
  return {
    minimum: () => minimum,
    live: async () => handle !== undefined && use({ projectId }, handle),
  };
}

const variants: Record<string, (fixture: Fixture) => void> = {
  "confirmation of an already enforced revocation": (f) => {
    const fence = generationFence(f);
    const revoke = f.provider.revokeAccess;
    f.provider.revokeAccess = async (ctx, input) => {
      const minimum = fence.minimum();
      if (
        ctx.projectId === projectId &&
        input.resourceId === resourceId &&
        input.slotIndex === 0 &&
        input.revokedGeneration < input.minimumGeneration &&
        input.minimumGeneration <= minimum
      )
        return { ok: true, value: { revoked: true, enforcedMinGeneration: minimum } };
      return revoke(ctx, input);
    };
  },
  "reset based on the live slot and minimum generation": (f) => {
    const fence = generationFence(f);
    const reset = f.provider.reset.bind(f.provider);
    const resets = f.resets;
    let extra = 0;
    f.resets = () => resets() + extra;
    f.provider.reset = async (ctx, input) => {
      const result = await reset(ctx, input);
      const minimum = fence.minimum();
      if (
        result.ok ||
        result.error.kind !== "attempt_superseded" ||
        minimum < input.minimumGeneration ||
        (await fence.live())
      )
        return result;
      extra++;
      return {
        ok: true,
        value: {
          verified: true,
          accessRevoked: true,
          enforcedMinGeneration: minimum,
          summaryDigest: `sha256:${"f".repeat(64)}`,
        },
      };
    };
  },
  "invalid input on conflicting access": ({ provider }) => {
    const issue = provider.issueAccess.bind(provider);
    provider.issueAccess = async (ctx, input) => {
      const result = await issue(ctx, input);
      return !result.ok && result.error.kind === "attempt_superseded"
        ? { ok: false, error: { kind: "invalid_input" } }
        : result;
    };
  },
  "missing lease after revocation": (f) => {
    const fence = generationFence(f);
    const revoke = f.provider.revokeAccess;
    f.provider.revokeAccess = async (ctx, input) =>
      (await fence.live()) ? revoke(ctx, input) : { ok: false, error: { kind: "not_found" } };
  },
};
for (const kind of ["not_found", "invalid_input", "revocation_failed", "reset_failed"] as const) {
  variants[`${kind} on stale requests`] = ({ provider }) => {
    const revoke = provider.revokeAccess.bind(provider);
    const reset = provider.reset.bind(provider);
    if (kind !== "reset_failed") {
      provider.revokeAccess = async (ctx, input) => {
        const result = await revoke(ctx, input);
        return !result.ok && result.error.kind === "attempt_superseded" ? { ok: false, error: { kind } } : result;
      };
    }
    provider.reset = async (ctx, input) => {
      const result = await reset(ctx, input);
      return !result.ok && result.error.kind === "attempt_superseded" ? { ok: false, error: { kind } } : result;
    };
  };
}
for (const [name, configure] of Object.entries(variants)) {
  test(`the resource provider suite accepts ${name}`, async () => {
    const cases = resourceProviderCases(async () => {
      const fixture = await open();
      configure(fixture);
      return fixture;
    });
    for (const { run } of cases) await run();
  });
}

describe("the resource provider suite catches broken connectors", () => {
  const guards: ReadonlyArray<readonly [string, (fixture: Fixture) => void, string?]> = [
    [
      "denies the old holder",
      (f) => {
        const latest = trackAccess(f);
        const reset = f.provider.reset.bind(f.provider);
        f.provider.reset = async (ctx, input) => {
          const { leaseId, leaseGeneration } = latest();
          if (input.leaseId === leaseId) return reset(ctx, input);
          const current = {
            ...input,
            leaseId,
            revokedGeneration: leaseGeneration,
            minimumGeneration: leaseGeneration + 1,
          };
          await f.provider.revokeAccess(ctx, current);
          return reset(ctx, current);
        };
      },
      "a stale reset that wipes the replacement",
    ],
    [
      "binds access",
      (f) => {
        const latest = trackAccess(f);
        const issue = f.provider.issueAccess;
        const use = f.use;
        f.provider.issueAccess = async (ctx, input) => {
          const result = await issue(ctx, input);
          if (result.ok || result.error.kind !== "attempt_superseded" || input.leaseId === latest().leaseId)
            return result;
          f.use = async (ctx, ref) => ref === "second" || use(ctx, ref);
          return { ok: true, value: { accessHandleRef: "second", enforcedMinGeneration: 1 } };
        };
      },
      "two live holders",
    ],
    [
      "binds access",
      (f) => {
        const revoke = f.provider.revokeAccess.bind(f.provider);
        f.provider.revokeAccess = (_, input) => revoke({ projectId }, input);
      },
      "cross-project revocation",
    ],
    [
      "refuses hooks on foreign targets",
      (f) => {
        const setup = f.provider.setup?.bind(f.provider);
        assert.ok(setup);
        f.provider.setup = (ctx, input) => setup(ctx, { ...input, resourceId });
      },
      "ignoring the hook resource",
    ],
    [
      "denies the old holder",
      (f) => {
        const latest = trackAccess(f);
        const revoke = f.provider.revokeAccess.bind(f.provider);
        f.provider.revokeAccess = (ctx, input) => {
          const { leaseId, leaseGeneration } = latest();
          if (leaseId === input.leaseId) return revoke(ctx, input);
          return revoke(ctx, {
            ...input,
            leaseId,
            revokedGeneration: leaseGeneration,
            minimumGeneration: leaseGeneration + 1,
          });
        };
      },
      "revoking the replacement with a stale lease",
    ],
    [
      "denies the old holder",
      (f) => {
        const latest = trackAccess(f);
        const revoke = f.provider.revokeAccess.bind(f.provider);
        f.provider.revokeAccess = async (ctx, input) =>
          input.revokedGeneration > 1 && input.revokedGeneration === latest().leaseGeneration
            ? { ok: true, value: { revoked: true, enforcedMinGeneration: input.minimumGeneration } }
            : revoke(ctx, input);
      },
      "ignoring later revocations",
    ],
    [
      "denies the old holder",
      (f) => {
        const revoke = f.provider.revokeAccess.bind(f.provider);
        f.provider.revokeAccess = async (ctx, input) => {
          const result = await revoke(ctx, {
            ...input,
            minimumGeneration: Math.min(input.minimumGeneration, input.revokedGeneration + 1),
          });
          return result.ok
            ? { ok: true, value: { ...result.value, enforcedMinGeneration: input.minimumGeneration } }
            : result;
        };
      },
      "enforcing only the next generation",
    ],
    [
      "distinguishes lost revocation replies",
      (f) => {
        const revoke = f.provider.revokeAccess.bind(f.provider);
        f.provider.revokeAccess = async (ctx, input) => {
          const result = await revoke(ctx, input);
          return !result.ok && result.error.kind === "io"
            ? { ok: false, error: { kind: "revocation_failed" } }
            : result;
        };
      },
      "reporting a lost reply as failed",
    ],
    ["distinguishes lost reset replies (before_effect)", reportResetFailure, "misreporting a lost reset reply"],
    ["distinguishes lost reset replies (after_effect)", reportResetFailure, "misreporting a lost reset reply"],
    ["refuses an aborted reset", reportResetFailure, "misreporting a timeout"],
    ...(["older", "newer"] as const).map((direction) => {
      const clamp = direction === "older" ? Math.max : Math.min;
      return [
        "denies the old holder",
        (f: Fixture) => {
          const latest = trackAccess(f);
          const revoke = f.provider.revokeAccess.bind(f.provider);
          f.provider.revokeAccess = (ctx, input) =>
            input.leaseId === latest().leaseId
              ? revoke(ctx, { ...input, revokedGeneration: clamp(input.revokedGeneration, latest().leaseGeneration) })
              : revoke(ctx, input);
        },
        `revoking with the ${direction} generation`,
      ] as const;
    }),
    [
      "control-side fencing",
      (f) => {
        const capabilities = f.provider.capabilities();
        f.provider.capabilities = () => ({ ...capabilities, executionSite: "host" });
      },
    ],
    [
      "checks live health",
      (f) => {
        f.provider.health = async () => ({ status: "unavailable", reason: "offline" });
      },
    ],
    [
      "binds access",
      (f) => {
        f.provider.issueAccess = async () => ({
          ok: true,
          value: { accessHandleRef: "unused", enforcedMinGeneration: 1 },
        });
      },
    ],
    [
      "refuses undeclared hooks",
      (f) => {
        const setup = f.provider.setup;
        assert.ok(setup);
        f.provider.setup = (ctx, input) => setup.call(f.provider, ctx, { ...input, hookSpec });
      },
    ],
    [
      "refuses hooks on foreign targets",
      (f) => {
        f.provider.setup = async () => ({ ok: true, value: undefined });
      },
    ],
    [
      "refuses undeclared hook arguments",
      (f) => {
        const setup = f.provider.setup?.bind(f.provider);
        assert.ok(setup);
        f.provider.setup = (ctx, input) => setup(ctx, { ...input, hookSpec });
      },
    ],
    [
      "validates declared arguments",
      (f) => {
        const caps = f.provider.capabilities();
        f.provider.capabilities = () => ({
          ...caps,
          registeredHooks: caps.registeredHooks.map((hook) => ({ ...hook, acceptsArgs: () => true })),
        });
      },
    ],
    [
      "rejects a revocation that does not advance",
      (f) => {
        const revoke = f.provider.revokeAccess.bind(f.provider);
        f.provider.revokeAccess = (ctx, input) =>
          revoke(ctx, { ...input, minimumGeneration: input.revokedGeneration + 1 });
      },
    ],
    [
      "refuses a reset with a malformed attempt ID",
      (f) => {
        const reset = f.provider.reset.bind(f.provider);
        f.provider.reset = (ctx, input) =>
          reset(ctx, { ...input, resetAttemptId: "10000000-0000-4000-8000-000000000001" });
      },
    ],
    [
      "refuses reset before revocation",
      (f) => {
        f.provider.reset = async () => ({
          ok: true,
          value: {
            verified: true,
            accessRevoked: true,
            enforcedMinGeneration: 2,
            summaryDigest: `sha256:${"f".repeat(64)}`,
          },
        });
      },
    ],
    [
      "denies the old holder",
      (f) => {
        const revoke = f.provider.revokeAccess.bind(f.provider);
        f.provider.revokeAccess = async (ctx, input) => {
          await revoke(ctx, input);
          f.use = async () => true;
          return { ok: true, value: { revoked: true, enforcedMinGeneration: input.minimumGeneration } };
        };
      },
    ],
    [
      "rejects stale access issuance",
      (f) => {
        const issue = f.provider.issueAccess.bind(f.provider);
        const revoke = f.provider.revokeAccess.bind(f.provider);
        let minimum = 1;
        f.provider.revokeAccess = async (ctx, input) => {
          const result = await revoke(ctx, input);
          if (result.ok) minimum = result.value.enforcedMinGeneration;
          return result;
        };
        f.provider.issueAccess = (ctx, input) =>
          issue(ctx, { ...input, leaseGeneration: Math.max(input.leaseGeneration, minimum) });
      },
    ],
    [
      "rejects weak reset evidence",
      (f) => {
        const reset = f.provider.reset.bind(f.provider);
        f.provider.reset = async (ctx, input) => {
          const result = await reset(ctx, input);
          return result.ok
            ? { ...result, value: { ...result.value, enforcedMinGeneration: input.revokedGeneration } }
            : result;
        };
      },
    ],
    [
      "refuses an aborted reset",
      (f) => {
        const reset = f.provider.reset.bind(f.provider);
        f.provider.reset = (ctx, input) => reset(ctx, { ...input, signal: new AbortController().signal });
      },
    ],
    [
      "distinguishes lost revocation replies",
      (f) => {
        f.loseReply = () => {};
      },
    ],
    [
      "distinguishes lost reset replies (before_effect)",
      (f) => {
        const reset = f.provider.reset.bind(f.provider);
        f.provider.reset = async (ctx, input) => {
          const result = await reset(ctx, input);
          return result.ok ? result : reset(ctx, input);
        };
      },
    ],
    [
      "distinguishes lost reset replies (after_effect)",
      (f) => {
        f.loseReply = () => {};
      },
    ],
  ];
  // Why: each connector breaks one rule and must fail its matching case by assertion.
  for (const [name, breakConnector, fault = "a faulty connector"] of guards) {
    test(`rejects ${fault} in the case that ${name}`, async () => {
      const found = resourceProviderCases(async () => {
        const fixture = await open();
        breakConnector(fixture);
        return fixture;
      }).find((candidate) => candidate.name.includes(name));
      assert.ok(found);
      await assert.rejects(found.run(), { code: "ERR_ASSERTION" });
    });
  }
});

// Why: tests need valid defaults, and an override must still satisfy both schema and rules.
test("lease and resource builders validate their overrides", () => {
  assert.equal(aHookSpec().targetRef, resourceId);
  assert.equal(aLeaseStatus().state, "held_by_run");
  assert.equal(aResourceStatus().status, "active");
  assert.throws(() => aHookSpec({ timeoutMs: 0 }), /schema rejects/);
  assert.throws(() => aLeaseStatus({ queueDepth: -1 }), /schema rejects/);
  assert.throws(() => aResourceStatus({ status: "retired", activeLeaseCount: 1 }), /rule/);
});
