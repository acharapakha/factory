// Entry "./sdk": the HTTP client, its public options and errors, and canonical JSON for verifying results.
import { createClient as httpClient } from "../documents/sdk.ts";
import type { CallOptions, ClientOptions } from "./http.ts";
import { watch } from "./watch.ts";

export { canonicalJson } from "./canonical.ts";
export {
  ApiError,
  type ApprovalDecisionOptions,
  type CallOptions,
  type ClientOptions,
  type StepUpOptions,
} from "./http.ts";
export type { ActivityEvent } from "./watch.ts";

export function createClient(options: ClientOptions) {
  const client = httpClient(options);
  const { signal } = options;
  return {
    ...client,
    /** Follow one attempt. Abort the signal when leaving the view. timeoutMs applies to each read. */
    watchRunActivity(runId: string, call?: CallOptions) {
      return watch(client, runId, signal, call);
    },
  };
}
