import type { EffectDeclaration, ToolCatalogueEntry } from "@acharapakha/factory-contracts";

/**
 * Where the value an effect would dispatch comes from, as trusted code establishes it. Each field answers one of
 * the six conditions for authorizing without a reviewer.
 */
export interface ValueSource {
  /** 1: the project and target object come from the authenticated binding. */
  readonly fromBinding: boolean;
  /** 3: the value comes from committed workflow state or another trusted store, not from the caller. */
  readonly valueFrom: "committed_state" | "trusted_store" | "caller";
  /** 3: that state independently justifies the value (an agent picking an enum value does not). */
  readonly justifiedByState: boolean;
  /** 4: trusted code generates the output from a closed set of values. */
  readonly closedSet: boolean;
  /** 5: the payload fields the caller supplied (a URL, free text, a recipient, an attachment, another target). */
  readonly callerSupplied: readonly string[];
  /** 6: the exact generated payload, policy revision, decision and receipt are recorded. */
  readonly recorded: boolean;
}

export type DeterministicConditionNumber = 1 | 2 | 3 | 4 | 5 | 6;

export type Eligibility =
  { readonly eligible: true } | { readonly eligible: false; readonly failed: readonly DeterministicConditionNumber[] };

/** Trusted code may authorize without a reviewer only when all six conditions hold; the failing ones are named. */
export function deterministicEligible(decl: EffectDeclaration, source: ValueSource): Eligibility {
  const holds: Record<DeterministicConditionNumber, boolean> = {
    1: source.fromBinding,
    2: decl.caller_controlled.length === 0,
    3: (source.valueFrom === "committed_state" || source.valueFrom === "trusted_store") && source.justifiedByState,
    4: source.closedSet,
    5: source.callerSupplied.length === 0,
    6: source.recorded,
  };
  const failed = ([1, 2, 3, 4, 5, 6] as const).filter((n) => !holds[n]);
  return failed.length === 0 ? { eligible: true } : { eligible: false, failed };
}

/** The closed list of tools admitted while the policy store is unreachable. */
const OUTAGE_LIST: ReadonlySet<string> = new Set(["record_evidence"]);

/**
 * Whether the gateway may admit `tool` on a cached policy during a policy-store outage. Its flag alone is not
 * enough: it must be on the closed list, reach only local, return no stored content (no D) and ask for no
 * approval or rendering (no F), propose no effect, only read or record evidence (R or H), and serve runs.
 */
export function outageSafe(tool: ToolCatalogueEntry): boolean {
  return (
    tool.outageSafe &&
    OUTAGE_LIST.has(tool.name) &&
    tool.audience === "run" &&
    tool.reach.length > 0 &&
    tool.reach.every((r) => r === "local") &&
    tool.labels.every((l) => l === "L") &&
    tool.effects.length === 0 &&
    tool.idempotency.length > 0 &&
    tool.idempotency.every((i) => i === "R" || i === "H")
  );
}
