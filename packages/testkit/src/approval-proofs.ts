import { createHash } from "node:crypto";
import { localStepUp, type StepUpStore } from "@acharapakha/factory-connectors/stepup-local";
import { applyStepEvent, planOperation } from "@acharapakha/factory-domain/effects";
import { approval, issueChallenge, matchStepScope, stepUpTransition } from "@acharapakha/factory-domain/policy";
import { stepUpConformance } from "@acharapakha/factory-ports/step-up/conformance";

export const approvalPolicy = { approval, issueChallenge, stepUpTransition, matchStepScope };
export const effectMachines = { planOperation, applyStepEvent };

const seed = Buffer.from("12345678901234567890");
const validCode = "081804";
const otherCode = "fixture-recovery-one";
const recoveryHashes = [createHash("sha256").update(otherCode).digest("hex")];

export function localProof(options: { store: StepUpStore; now: () => number; monotonicNow: () => number }) {
  return localStepUp({ seed, recoveryHashes, ...options });
}

export function postgresStepUpConformance(create: () => Promise<StepUpStore>) {
  stepUpConformance("PostgreSQL", async (now) => localProof({ store: await create(), now, monotonicNow: now }), {
    seed,
    validCode,
    otherCode,
  });
}
