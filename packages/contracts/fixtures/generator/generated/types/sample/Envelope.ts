import type { Content } from "../../../src/generics.ts";
import type { Channel } from "../common/Channel.ts";
import type { Digest } from "../common/Digest.ts";
import type { Instant } from "../common/Instant.ts";
import type { ProjectId } from "../common/ProjectId.ts";
import type { TurnSeq } from "../common/TurnSeq.ts";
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
  owner?: ProjectId;
  literal?: { "x-factory-open": true; enum: ["a"]; $ref: "urn:factory:common:Instant:1" };
  body?: Content<Instant, "urn:factory:common:Instant:1">;
  bodies?: Content<Instant, "urn:factory:common:Instant:1">[];
  bodyDigest?: Digest;
  turn?: TurnSeq;
  /**
   * @minItems 1
   * @maxItems 3
   */
  attempts?: number[];
}
