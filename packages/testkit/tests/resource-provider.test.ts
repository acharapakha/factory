import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { HookSpec } from "@acharapakha/factory-contracts";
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

describe("the resource provider suite catches broken connectors", () => {
  const guards: ReadonlyArray<readonly [string, (fixture: Awaited<ReturnType<typeof open>>) => void]> = [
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
  for (const [name, breakConnector] of guards) {
    test(`rejects a faulty connector in the case that ${name}`, async () => {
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
