import type { ErrorObject } from "ajv";
import type { HookSpec } from "../types/resources/HookSpec.ts";
import type { LeaseDeniedEvent } from "../types/resources/LeaseDeniedEvent.ts";
import type { LeaseDeniedSignal } from "../types/resources/LeaseDeniedSignal.ts";
import type { LeaseExpiredEvent } from "../types/resources/LeaseExpiredEvent.ts";
import type { LeaseForceReleasedEvent } from "../types/resources/LeaseForceReleasedEvent.ts";
import type { LeaseGrantedEvent } from "../types/resources/LeaseGrantedEvent.ts";
import type { LeaseGrantedSignal } from "../types/resources/LeaseGrantedSignal.ts";
import type { LeaseHolderFencedEvent } from "../types/resources/LeaseHolderFencedEvent.ts";
import type { LeaseQuarantinedEvent } from "../types/resources/LeaseQuarantinedEvent.ts";
import type { LeaseQueueCancelledEvent } from "../types/resources/LeaseQueueCancelledEvent.ts";
import type { LeaseQueuedEvent } from "../types/resources/LeaseQueuedEvent.ts";
import type { LeaseReleaseActivityInput } from "../types/resources/LeaseReleaseActivityInput.ts";
import type { LeaseReleaseDisposition } from "../types/resources/LeaseReleaseDisposition.ts";
import type { LeaseReleasePendingEvent } from "../types/resources/LeaseReleasePendingEvent.ts";
import type { LeaseReleaseRequest } from "../types/resources/LeaseReleaseRequest.ts";
import type { LeaseRenewedEvent } from "../types/resources/LeaseRenewedEvent.ts";
import type { LeaseResetVerifiedEvent } from "../types/resources/LeaseResetVerifiedEvent.ts";
import type { LeaseVerificationHoldExpiredEvent } from "../types/resources/LeaseVerificationHoldExpiredEvent.ts";
import type { LeaseVerificationHoldExtendedEvent } from "../types/resources/LeaseVerificationHoldExtendedEvent.ts";
import type { LeaseVerificationHoldStartedEvent } from "../types/resources/LeaseVerificationHoldStartedEvent.ts";
import type { ResourceDrainingEvent } from "../types/resources/ResourceDrainingEvent.ts";
import type { ResourceHealthChangedEvent } from "../types/resources/ResourceHealthChangedEvent.ts";
import type { ResourceRegisteredEvent } from "../types/resources/ResourceRegisteredEvent.ts";
import type { ResourceRegistrationFailedEvent } from "../types/resources/ResourceRegistrationFailedEvent.ts";
import type { ResourceRetiredEvent } from "../types/resources/ResourceRetiredEvent.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateHookSpec: Validator<HookSpec>;
export declare const validateLeaseDeniedEvent: Validator<LeaseDeniedEvent>;
export declare const validateLeaseDeniedSignal: Validator<LeaseDeniedSignal>;
export declare const validateLeaseExpiredEvent: Validator<LeaseExpiredEvent>;
export declare const validateLeaseForceReleasedEvent: Validator<LeaseForceReleasedEvent>;
export declare const validateLeaseGrantedEvent: Validator<LeaseGrantedEvent>;
export declare const validateLeaseGrantedSignal: Validator<LeaseGrantedSignal>;
export declare const validateLeaseHolderFencedEvent: Validator<LeaseHolderFencedEvent>;
export declare const validateLeaseQuarantinedEvent: Validator<LeaseQuarantinedEvent>;
export declare const validateLeaseQueueCancelledEvent: Validator<LeaseQueueCancelledEvent>;
export declare const validateLeaseQueuedEvent: Validator<LeaseQueuedEvent>;
export declare const validateLeaseReleaseActivityInput: Validator<LeaseReleaseActivityInput>;
export declare const validateLeaseReleaseDisposition: Validator<LeaseReleaseDisposition>;
export declare const validateLeaseReleasePendingEvent: Validator<LeaseReleasePendingEvent>;
export declare const validateLeaseReleaseRequest: Validator<LeaseReleaseRequest>;
export declare const validateLeaseRenewedEvent: Validator<LeaseRenewedEvent>;
export declare const validateLeaseResetVerifiedEvent: Validator<LeaseResetVerifiedEvent>;
export declare const validateLeaseVerificationHoldExpiredEvent: Validator<LeaseVerificationHoldExpiredEvent>;
export declare const validateLeaseVerificationHoldExtendedEvent: Validator<LeaseVerificationHoldExtendedEvent>;
export declare const validateLeaseVerificationHoldStartedEvent: Validator<LeaseVerificationHoldStartedEvent>;
export declare const validateResourceDrainingEvent: Validator<ResourceDrainingEvent>;
export declare const validateResourceHealthChangedEvent: Validator<ResourceHealthChangedEvent>;
export declare const validateResourceRegisteredEvent: Validator<ResourceRegisteredEvent>;
export declare const validateResourceRegistrationFailedEvent: Validator<ResourceRegistrationFailedEvent>;
export declare const validateResourceRetiredEvent: Validator<ResourceRetiredEvent>;
