export { criticalFindings } from "@acharapakha/factory-domain/policy";
export { addWaitForEdge } from "@acharapakha/factory-domain/work";
export { approvalPolicy, effectMachines, localProof, postgresStepUpConformance } from "./approval-proofs.ts";
export {
  aFence,
  aHookSpec,
  aLeaseStatus,
  aLogicalTurn,
  aProjectPair,
  aResourceStatus,
  aTurnCommit,
  type Overrides,
} from "./builders/index.ts";
export { aRelease } from "./builders/release.ts";
export { resolveTestSettings } from "./builders/settings.ts";
export { FakeClientAuth } from "./client-auth.ts";
export { type StartFaultsOptions, startFaults } from "./faults.ts";
export { FakeResourceProvider } from "./resource-provider.ts";

import {
  checkpointMutations,
  deliveryTransition,
  publicationMutations,
  stagedMessageTransition,
} from "@acharapakha/factory-domain/channel";
import { joinLabels } from "@acharapakha/factory-domain/policy";
import {
  logicalTurnTransition,
  recoveryPlan,
  runFenceTransition,
  runTransition,
} from "@acharapakha/factory-domain/runs";

export const testRunRules = { joinLabels, logicalTurnTransition, recoveryPlan, runFenceTransition, runTransition };
export const testChannelRules = {
  joinLabels,
  checkpointMutations,
  deliveryTransition,
  publicationMutations,
  stagedMessageTransition,
  logicalTurnTransition,
};
