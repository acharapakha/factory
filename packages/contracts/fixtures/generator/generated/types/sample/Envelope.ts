import type { Channel } from "../common/Channel.ts";
import type { Probe } from "../sample/Probe.ts";

/**
 * A closed object that uses every other construct the profile allows.
 */
export interface Envelope {
  requestId: string;
  source?: string;
  channel?: Channel;
  probe: Probe;
  note?: string | null;
  retryAfterMs: number;
  amount?: {
    amount: string;
    currency: "EUR" | "USD";
  };
  labels: {
    [k: string]: string | undefined;
  };
  /**
   * @minItems 1
   * @maxItems 3
   */
  attempts?: number[];
}
