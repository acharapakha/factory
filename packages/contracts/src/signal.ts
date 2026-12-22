// Typed received-signal check: validates a Temporal signal payload against both its declared
// schema and cross-field rules (scoped to its schema ID), after normalizing through plainJson.
// Does not import Temporal.

import { SIGNAL_VALIDATORS } from "../documents/signal-validators.ts";
import type { AllSignals, SignalDefinition, SignalName } from "../documents/temporal.ts";
import { type JsonValue, plainJson } from "./canonical.ts";
import type { RuleContext } from "./rules.ts";

/**
 * Typed non-retryable error thrown when a received Temporal signal fails schema validation or
 * cross-field rules.
 */
export class SignalContractError extends Error {
  readonly code = "invalid_signal" as const;
  readonly nonRetryable = true as const;
  readonly signal: SignalName;
  readonly details: readonly string[];

  constructor(signal: SignalName, details: readonly string[]) {
    super(`${signal}: invalid_signal${details.length > 0 ? ` (${details.join("; ")})` : ""}`);
    this.name = "SignalContractError";
    this.signal = signal;
    this.details = details;
  }
}

/**
 * Validates a received payload for a declared Temporal signal against both its schema and
 * cross-field rules (including rules scoped to its schema ID), returning the plain-JSON-normalized
 * typed payload or throwing `SignalContractError`.
 */
export function checkSignal<N extends SignalName>(
  decl: N | SignalDefinition<N, AllSignals[N]>,
  payload: unknown,
  context?: Omit<RuleContext, "schemaId">,
): AllSignals[N] {
  const name: N = typeof decl === "string" ? decl : decl.name;
  const validate = SIGNAL_VALIDATORS[name];
  if (validate === undefined) {
    throw new SignalContractError(name, [`unknown signal declaration "${name}"`]);
  }
  let plainPayload: JsonValue;
  try {
    plainPayload = plainJson(payload);
  } catch (e) {
    throw new SignalContractError(name, [e instanceof Error ? e.message : String(e)]);
  }
  const errors = validate(plainPayload, context);
  if (errors.length > 0) {
    throw new SignalContractError(name, errors);
  }
  return plainPayload as unknown as AllSignals[N];
}
