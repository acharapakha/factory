// deterministicEligible holds only when all six conditions do and names each that fails; outageSafe admits a tool
// during a policy-store outage only when it meets every part of the outage rule, whatever its flag says.
import { describe, expect, it } from "bun:test";
import type { EffectDeclaration, ToolCatalogueEntry } from "@acharapakha/factory-contracts";
import { deterministicEligible, outageSafe, type ValueSource } from "../src/index.ts";
import { EFFECT_CLASSES } from "./effect-classes.ts";

const STATUS = EFFECT_CLASSES.find((c) => c.effectClass === "tracker_status");
if (!STATUS) expect.unreachable();
const STATUS_DECL: EffectDeclaration = STATUS;

const TRUSTED: ValueSource = {
  fromBinding: true,
  valueFrom: "committed_state",
  justifiedByState: true,
  closedSet: true,
  callerSupplied: [],
  recorded: true,
};

const RECORD_EVIDENCE: ToolCatalogueEntry = {
  name: "record_evidence",
  version: "1.0.0",
  inputSchemaId: "urn:factory:evidence:EvidenceBody:1",
  outputSchemaId: "urn:factory:evidence:EvidenceAcceptance:1",
  owner: "context",
  requiredScope: "evidence.report",
  actors: ["run"],
  audience: "run",
  idempotency: ["H"],
  labels: ["L"],
  reach: ["local"],
  effects: [],
  failures: ["attempt_superseded"],
  outageSafe: true,
};

describe("eligibility", () => {
  it("a status update from committed state, closed values and a recorded payload is eligible", () => {
    expect(deterministicEligible(STATUS_DECL, TRUSTED)).toStrictEqual({ eligible: true });
    expect(deterministicEligible(STATUS_DECL, { ...TRUSTED, valueFrom: "trusted_store" })).toStrictEqual({
      eligible: true,
    });
  });

  it("each condition failing alone makes it ineligible and is named", () => {
    const cases: [number, EffectDeclaration, ValueSource][] = [
      [1, STATUS_DECL, { ...TRUSTED, fromBinding: false }],
      [2, { ...STATUS_DECL, caller_controlled: ["body"] }, TRUSTED],
      [3, STATUS_DECL, { ...TRUSTED, valueFrom: "caller" }],
      [3, STATUS_DECL, { ...TRUSTED, justifiedByState: false }],
      [4, STATUS_DECL, { ...TRUSTED, closedSet: false }],
      [5, STATUS_DECL, { ...TRUSTED, callerSupplied: ["text"] }],
      [6, STATUS_DECL, { ...TRUSTED, recorded: false }],
    ];
    for (const [condition, decl, source] of cases)
      expect<unknown>(deterministicEligible(decl, source), `${condition}`).toStrictEqual({
        eligible: false,
        failed: [condition],
      });
  });

  it("an unknown runtime valueFrom fails condition 3", () => {
    const source: ValueSource = { ...TRUSTED, valueFrom: "untrusted_cache" as unknown as ValueSource["valueFrom"] };
    expect(deterministicEligible(STATUS_DECL, source)).toStrictEqual({ eligible: false, failed: [3] });
  });

  it("a status publisher given arbitrary caller text is rejected on condition 5 among others", () => {
    const r = deterministicEligible(STATUS_DECL, { ...TRUSTED, valueFrom: "caller", callerSupplied: ["text"] });
    expect(r).toStrictEqual({ eligible: false, failed: [3, 5] });
  });

  it("record_evidence as catalogued is outage-safe", () => {
    expect(outageSafe(RECORD_EVIDENCE)).toBe(true);
    expect(outageSafe({ ...RECORD_EVIDENCE, idempotency: ["R", "H"] })).toBe(true);
  });

  it("a tool that breaks any part of the outage rule is not outage-safe, even when flagged", () => {
    const broken: [string, ToolCatalogueEntry][] = [
      ["not flagged", { ...RECORD_EVIDENCE, outageSafe: false }],
      ["not on the closed list", { ...RECORD_EVIDENCE, name: "pipeline_read" }],
      ["reach above local", { ...RECORD_EVIDENCE, reach: ["local", "project_inert"] }],
      ["returns stored content", { ...RECORD_EVIDENCE, labels: ["L", "D"] }],
      ["can ask for an approval", { ...RECORD_EVIDENCE, labels: ["F"] }],
      ["proposes an effect", { ...RECORD_EVIDENCE, effects: ["git_push"] }],
      ["stages a turn", { ...RECORD_EVIDENCE, idempotency: ["T"] }],
      ["runs a command", { ...RECORD_EVIDENCE, idempotency: ["H", "C"] }],
      ["runs an operation", { ...RECORD_EVIDENCE, idempotency: ["O"] }],
      ["serves humans", { ...RECORD_EVIDENCE, audience: "human" }],
      ["empty reach", { ...RECORD_EVIDENCE, reach: [] }],
      ["empty idempotency", { ...RECORD_EVIDENCE, idempotency: [] }],
      ["unknown label", { ...RECORD_EVIDENCE, labels: ["X" as unknown as ToolCatalogueEntry["labels"][number]] }],
      ["unknown reach", { ...RECORD_EVIDENCE, reach: ["unknown" as unknown as ToolCatalogueEntry["reach"][number]] }],
      [
        "unknown idempotency",
        { ...RECORD_EVIDENCE, idempotency: ["X" as unknown as ToolCatalogueEntry["idempotency"][number]] },
      ],
    ];
    for (const [why, tool] of broken) expect(outageSafe(tool), why).toBe(false);
  });
});
