import { gate } from "./runner.ts";
import { compile, type Service } from "./schema.ts";

export function readiness(role: Service) {
  return gate(compile(), role);
}

export type { ProjectContext } from "./bindings.ts";
export { ProvisionError, type RefusalCode, StorageError, StorageRefusal, TransactionError } from "./errors.ts";
export { keepReady } from "./lasting.ts";
export {
  isOwner,
  listPositions,
  openRepositories,
  readLedger,
  readsAsOwner,
  recordActivity,
} from "./repositories/activity.ts";
export {
  listApprovals,
  listOpenApprovals,
  readApprovalChallenge,
  readApprovalResult,
  readReleaseReceipt,
  recordApproval,
} from "./repositories/approvals.ts";
export {
  bindRunToken,
  checkRunTokenBinding,
  readChangeSummary,
  readLaunchBinding,
  readLaunchContent,
  readRunAdmission,
  readRunSettings,
  recordAssembly,
  recordTranscript,
} from "./repositories/assemblies.ts";
export {
  type AdmitCapacityOptions,
  admitCapacitySlot,
  type CapacityPoolInput,
  readCapacityPools,
  recordCapacityPool,
  releaseCapacitySlot,
} from "./repositories/capacity.ts";
export { carriedApproval } from "./repositories/carried.ts";
export {
  bindBatch,
  commitTurn,
  readBinding,
  readCommit,
  stageDelegation,
  stageMessage,
  stageQuestion,
} from "./repositories/channel.ts";
export { listCitations, recordCitation } from "./repositories/citations.ts";
export {
  recordDelegationDecision,
  recordDelegationEnd,
  recordStageFinal,
} from "./repositories/delegations.ts";
export { effectTransaction } from "./repositories/effects.ts";
export type { Artifact, LedgerEntry } from "./repositories/evidence.ts";
export {
  handoffsFor,
  readHandoffs,
  removeHandoff,
  type StoredHandoff,
} from "./repositories/handoffs.ts";
export { ownerStep, readHumanStep, recordHumanStep, submitHumanReport } from "./repositories/human-steps.ts";
export {
  type AdmissionOutcome,
  type AdmissionPolicy,
  changeAdmission,
  DUPLICATE_START,
  type Intake,
  type IntakeTicket,
  MACHINE_TICKET_OPEN,
  OPEN_ITEM,
  REPAIR_SOURCE,
  RETRO_SOURCE,
  readAdmission,
  readIntake,
  readItemIntake,
  readOpenIntake,
  readRepairSource,
  recordAdmission,
  resolveTakenOverWork,
  START_NOT_DELIVERED,
  SUGGESTION_SOURCE,
  submitIntake,
  submitRepair,
  WORK_TYPE_MISMATCH,
  WORK_TYPE_RELEASE_MISMATCH,
} from "./repositories/intakes.ts";
export {
  answerSuggestion,
  endDeliveryWait,
  listStageTurns,
  readItem,
  readStageOutputs,
  readWork,
  recordItemTransition,
  recordReproduction,
  startDeliveryWait,
  submitDirection,
  takeStageTurn,
} from "./repositories/items.ts";
export {
  confirmLost,
  confirmRestart,
  noteStandstills,
  recoverStageTurns,
  type Standstill,
  settleStandstill,
} from "./repositories/lost-items.ts";
export { readMailbox, readPresentation, redirectDelivery, scanMailbox } from "./repositories/mailbox.ts";
export { type MeterRequest, readTurnAllowance, recordTurnAdmission } from "./repositories/meter.ts";
export {
  recordTurnTiming,
  recordWorkInterval,
  type TurnTiming,
  type WorkInterval,
} from "./repositories/observations.ts";
export type { Intent } from "./repositories/outbox.ts";
export {
  hasOpenItems,
  isProjectActive,
  type OwnerLayer,
  type PlaceAccess,
  type ProjectClaim,
  type ProjectDirectory,
  type ProjectIdentities,
  type ProjectPosition,
  type ProjectSetup,
  type ResolvedSettings,
  readActiveRelease,
  readProjectSetup,
  readProjectStatus,
  readRunPlace,
  readTicketPlace,
  type StoredSetup,
} from "./repositories/projects.ts";
export { readQuotaAccount, recordQuotaActivity } from "./repositories/quota.ts";
export {
  type Reads,
  readAfterStarts,
  readApproval,
  readEffect,
  readPlanAnswer,
  readTogether,
  reviewDigest,
} from "./repositories/reads.ts";
export {
  acceptCommand,
  acceptCommandAfter,
  type CommandRequest,
  declineCommand,
  readDeliveredCommand,
  readReceipt,
  replayCommand,
} from "./repositories/receipts.ts";
export { listRelayProblems, pollRelay, type RelayAnswer, type RelayTargets, relayOnce } from "./repositories/relay.ts";
export {
  type RuntimeProfile,
  type RuntimeReleaseInput,
  type RuntimeReleaseRecord,
  readItemManifest,
  readRuntimeProfile,
  readRuntimeRelease,
  readStageRuntime,
  recordItemManifest,
  recordRuntimeRelease,
  recordStageRuntime,
  revokeRuntimeRelease,
  type StageRuntimePinOptions,
} from "./repositories/releases.ts";
export { answerAsk, checkWriterRemarks, postRemark, writerTalk } from "./repositories/remarks.ts";
export {
  countUnreadMail,
  type Derivation,
  presentObjective,
  type RunEvidence,
  readRunEvidence,
  readTurnSources,
  readWorkPath,
  recordCheckpoint,
  recordItemText,
  recordProviderWait,
  recordRunEvidence,
  recordRunOutline,
  recordTurnObjective,
  recordWriterChoice,
  withheld,
} from "./repositories/run-evidence.ts";
export {
  abandonTurn,
  fenceAttempt,
  readAgentRecords,
  readCommittedTurn,
  readEndedRuns,
  readReservation,
  readRunItem,
  readRunState,
  readRunTransition,
  readTurn,
  readTurnOrigin,
  readTurnSeal,
  recordRunConversation,
  recordRunTransition,
  recordTurnUsage,
  releaseLostAgent,
  reserveTurn,
  saveQuestion,
} from "./repositories/runs.ts";
export {
  noteSetupFile,
  readSettingsHistory,
  readSettingsLayer,
  readSetupDenials,
  recordSettingsLayer,
  recordSnapshot,
  type SettingsLayerRevision,
  type SnapshotLayers,
  type SnapshotPlacement,
} from "./repositories/settings.ts";
export { keepShipRecord } from "./repositories/ship.ts";
export { stepUpStore } from "./repositories/step-up.ts";
export { takeOverWork } from "./repositories/takeovers.ts";
export { readConversation, resolveOwnerWait } from "./repositories/talk.ts";
export { type ChatSession, type ChatTurn, readTicketReturns, ticketChatStore } from "./repositories/ticket-chat.ts";
export {
  advanceTrackerUpdate,
  readTrackerVersion,
  reconcileTrackerUpdates,
  settleTrackerUpdates,
  type TrackerStatus,
  type TrackerUpdate,
} from "./repositories/tracker-updates.ts";
export type { LastReview, RunToken } from "./statements/assemblies.ts";
export type { ItemTiming, TimedInterval, TimedTurn } from "./statements/observations.ts";
export type { QuotaAccount, QuotaReading, QuotaRetry } from "./statements/quota.ts";
export type { RunMetadata } from "./statements/run-evidence.ts";
export type { ReservedTurn, StoredRunState } from "./statements/runs.ts";
