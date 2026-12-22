import type { ErrorObject } from "ajv";
import type { BatchRequest } from "../types/messaging/BatchRequest.ts";
import type { BoundBatch } from "../types/messaging/BoundBatch.ts";
import type { Delivery } from "../types/messaging/Delivery.ts";
import type { DeliveryDisposition } from "../types/messaging/DeliveryDisposition.ts";
import type { DeliveryState } from "../types/messaging/DeliveryState.ts";
import type { MailboxScanDisposition } from "../types/messaging/MailboxScanDisposition.ts";
import type { MailboxScanRequest } from "../types/messaging/MailboxScanRequest.ts";
import type { Message } from "../types/messaging/Message.ts";
import type { MessageIdentity } from "../types/messaging/MessageIdentity.ts";
import type { MessageKind } from "../types/messaging/MessageKind.ts";
import type { PresentationDisposition } from "../types/messaging/PresentationDisposition.ts";
import type { PresentationRequest } from "../types/messaging/PresentationRequest.ts";
import type { RedirectDisposition } from "../types/messaging/RedirectDisposition.ts";
import type { RedirectRequest } from "../types/messaging/RedirectRequest.ts";
import type { RefusedDelivery } from "../types/messaging/RefusedDelivery.ts";
import type { StagedRequest } from "../types/messaging/StagedRequest.ts";
import type { SteerResolution } from "../types/messaging/SteerResolution.ts";
import type { SystemMessageKind } from "../types/messaging/SystemMessageKind.ts";
import type { TurnCommit } from "../types/messaging/TurnCommit.ts";
import type { TurnDisposition } from "../types/messaging/TurnDisposition.ts";
import type { TurnState } from "../types/messaging/TurnState.ts";
import type { TypedMessageBody } from "../types/messaging/TypedMessageBody.ts";

/** A standalone Ajv validator: a type guard that leaves its errors on the function. */
interface Validator<T> {
  (data: unknown): data is T;
  errors?: ErrorObject[] | null;
}

export declare const validateBatchRequest: Validator<BatchRequest>;
export declare const validateBoundBatch: Validator<BoundBatch>;
export declare const validateDelivery: Validator<Delivery>;
export declare const validateDeliveryDisposition: Validator<DeliveryDisposition>;
export declare const validateDeliveryState: Validator<DeliveryState>;
export declare const validateMailboxScanDisposition: Validator<MailboxScanDisposition>;
export declare const validateMailboxScanRequest: Validator<MailboxScanRequest>;
export declare const validateMessage: Validator<Message>;
export declare const validateMessageIdentity: Validator<MessageIdentity>;
export declare const validateMessageKind: Validator<MessageKind>;
export declare const validatePresentationDisposition: Validator<PresentationDisposition>;
export declare const validatePresentationRequest: Validator<PresentationRequest>;
export declare const validateRedirectDisposition: Validator<RedirectDisposition>;
export declare const validateRedirectRequest: Validator<RedirectRequest>;
export declare const validateRefusedDelivery: Validator<RefusedDelivery>;
export declare const validateStagedRequest: Validator<StagedRequest>;
export declare const validateSteerResolution: Validator<SteerResolution>;
export declare const validateSystemMessageKind: Validator<SystemMessageKind>;
export declare const validateTurnCommit: Validator<TurnCommit>;
export declare const validateTurnDisposition: Validator<TurnDisposition>;
export declare const validateTurnState: Validator<TurnState>;
export declare const validateTypedMessageBody: Validator<TypedMessageBody>;
