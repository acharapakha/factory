import type { ErrorObject } from "ajv";
import type { AssemblyReceipt } from "../types/session/AssemblyReceipt.ts";
import type { AttemptRequest } from "../types/session/AttemptRequest.ts";
import type { CredentialIsolationEvidence } from "../types/session/CredentialIsolationEvidence.ts";
import type { FenceReason } from "../types/session/FenceReason.ts";
import type { JournalRef } from "../types/session/JournalRef.ts";
import type { JournalRequest } from "../types/session/JournalRequest.ts";
import type { MailboxWakeup } from "../types/session/MailboxWakeup.ts";
import type { ProvisionDisposition } from "../types/session/ProvisionDisposition.ts";
import type { QuotaPollRequest } from "../types/session/QuotaPollRequest.ts";
import type { RunCommandSignal } from "../types/session/RunCommandSignal.ts";
import type { RunFence } from "../types/session/RunFence.ts";
import type { RunOutcome } from "../types/session/RunOutcome.ts";
import type { RunStart } from "../types/session/RunStart.ts";
import type { RunTransitionReceipt } from "../types/session/RunTransitionReceipt.ts";
import type { RunTransitionRequest } from "../types/session/RunTransitionRequest.ts";
import type { SessionProbeRequest } from "../types/session/SessionProbeRequest.ts";
import type { SessionProbeResult } from "../types/session/SessionProbeResult.ts";
import type { TeardownRequest } from "../types/session/TeardownRequest.ts";
import type { TeardownResult } from "../types/session/TeardownResult.ts";
import type { TurnAbandonDisposition } from "../types/session/TurnAbandonDisposition.ts";
import type { TurnAbandonEvent } from "../types/session/TurnAbandonEvent.ts";
import type { TurnAbandonRequest } from "../types/session/TurnAbandonRequest.ts";
import type { TurnExecution } from "../types/session/TurnExecution.ts";
import type { TurnExecutionResult } from "../types/session/TurnExecutionResult.ts";
import type { TurnReservationRequest } from "../types/session/TurnReservationRequest.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateAssemblyReceipt: Validator<AssemblyReceipt>;
export declare const validateAttemptRequest: Validator<AttemptRequest>;
export declare const validateCredentialIsolationEvidence: Validator<CredentialIsolationEvidence>;
export declare const validateFenceReason: Validator<FenceReason>;
export declare const validateJournalRef: Validator<JournalRef>;
export declare const validateJournalRequest: Validator<JournalRequest>;
export declare const validateMailboxWakeup: Validator<MailboxWakeup>;
export declare const validateProvisionDisposition: Validator<ProvisionDisposition>;
export declare const validateQuotaPollRequest: Validator<QuotaPollRequest>;
export declare const validateRunCommandSignal: Validator<RunCommandSignal>;
export declare const validateRunFence: Validator<RunFence>;
export declare const validateRunOutcome: Validator<RunOutcome>;
export declare const validateRunStart: Validator<RunStart>;
export declare const validateRunTransitionReceipt: Validator<RunTransitionReceipt>;
export declare const validateRunTransitionRequest: Validator<RunTransitionRequest>;
export declare const validateSessionProbeRequest: Validator<SessionProbeRequest>;
export declare const validateSessionProbeResult: Validator<SessionProbeResult>;
export declare const validateTeardownRequest: Validator<TeardownRequest>;
export declare const validateTeardownResult: Validator<TeardownResult>;
export declare const validateTurnAbandonDisposition: Validator<TurnAbandonDisposition>;
export declare const validateTurnAbandonEvent: Validator<TurnAbandonEvent>;
export declare const validateTurnAbandonRequest: Validator<TurnAbandonRequest>;
export declare const validateTurnExecution: Validator<TurnExecution>;
export declare const validateTurnExecutionResult: Validator<TurnExecutionResult>;
export declare const validateTurnReservationRequest: Validator<TurnReservationRequest>;
