import { err, type Result } from "@acharapakha/factory-contracts/kernel";
import { EXACT_LIMITS, scanExact } from "@acharapakha/factory-platform/scan";
import { SECRET_NAME, type SecretStore } from "@acharapakha/factory-ports/secret-store";
import { validAddress } from "./accounts.ts";

export type ScanReason = "values_unavailable" | "scan_failed" | "exact_match";

export interface ScanHost<R extends string> {
  readonly projectId: string;
  readonly store: Pick<SecretStore, "list" | "get">;
  /** Trusted snapshot at release, including every value replaced during this output interval. */
  activeValues(): {
    readonly provider: readonly Uint8Array[];
    readonly accountEmails?: readonly string[];
    readonly rotated: readonly Uint8Array[];
    readonly runToken: Uint8Array;
  };
  quarantine(bytes: Uint8Array): Promise<void>;
  contain(reason: R): Promise<void>;
}

type ScanFailure = ScanReason | "too_large";

type Value = Uint8Array | { readonly asciiCaseInsensitive: string };

/** Gets why a scan came to no result, as a fixed code. */
type Failed = (cause: string) => void;

function check(bytes: Uint8Array, values: readonly Value[], failed?: Failed): ScanFailure | undefined {
  try {
    const result = scanExact(bytes, values);
    if (!result.ok) {
      if (result.error.kind === "too-many-findings") return "exact_match";
      failed?.(result.error.kind);
      if (result.error.kind === "input-too-large" || result.error.kind === "decode-budget-exceeded") return "too_large";
      return "scan_failed";
    }
    return result.value.length === 0 ? undefined : "exact_match";
  } catch {
    failed?.("threw");
    return "scan_failed";
  }
}

export async function scan(
  host: Pick<ScanHost<string>, "projectId" | "store" | "activeValues">,
  bytes: Uint8Array,
  failed?: Failed,
): Promise<ScanReason | undefined> {
  const failure = await scanContent(host, bytes, failed);
  return failure === "too_large" ? "scan_failed" : failure;
}

export async function scanContent(
  host: Pick<ScanHost<string>, "projectId" | "store" | "activeValues">,
  bytes: Uint8Array,
  failed?: Failed,
): Promise<ScanFailure | undefined> {
  try {
    const { projectId, store } = host;
    if (typeof projectId !== "string" || projectId.includes("/") || !SECRET_NAME.test(projectId))
      return "values_unavailable";
    const prefix = `contained/${projectId}/`;
    const names = await store.list();
    if (names.ok !== true || !Array.isArray(names.value)) return "values_unavailable";
    const batch: Value[] = [];
    function add(value: Value): ScanFailure | undefined {
      batch.push(value);
      if (batch.length < EXACT_LIMITS.maxValues) return undefined;
      const failure = check(bytes, batch, failed);
      batch.length = 0;
      return failure;
    }
    function addSecret(value: Uint8Array) {
      if (!(value instanceof Uint8Array) || !value.length) return "values_unavailable";
      return add(value);
    }
    for (const name of names.value) {
      if (typeof name !== "string" || !SECRET_NAME.test(name)) return "values_unavailable";
      if (!name.startsWith(prefix)) continue;
      const secret = await store.get(name);
      if (secret.ok !== true) return "values_unavailable";
      const failure = addSecret(secret.value.reveal());
      if (failure) return failure;
    }

    const { provider, rotated, runToken, accountEmails = [] } = host.activeValues();
    if (
      !Array.isArray(provider) ||
      !Array.isArray(rotated) ||
      !Array.isArray(accountEmails) ||
      (provider.length === 0 && accountEmails.length === 0)
    )
      return "values_unavailable";
    for (const values of [provider, rotated, [runToken]]) {
      for (const value of values) {
        const failure = addSecret(value);
        if (failure) return failure;
      }
    }
    for (const address of accountEmails) {
      if (!validAddress(address)) return "values_unavailable";
      const failure = add({ asciiCaseInsensitive: address });
      if (failure) return failure;
    }
    return batch.length === 0 ? undefined : check(bytes, batch, failed);
  } catch {
    return "values_unavailable";
  }
}

type Failure<R> = { readonly kind: R | "quarantine_failed" | "containment_failed" };

export async function withhold<R extends string>(
  host: ScanHost<R>,
  bytes: Uint8Array,
  reason: R,
): Promise<Result<never, Failure<R>>> {
  let kind: Failure<R>["kind"] = reason;
  try {
    await host.quarantine(bytes);
  } catch {
    kind = "quarantine_failed";
  }
  try {
    await host.contain(reason);
  } catch {
    kind = "containment_failed";
  }
  return err({ kind });
}
