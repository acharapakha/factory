import type { Id } from "../common/Id.ts";

/**
 * The aggregate a fact belongs to, with the revision allocated atomically with the fact. Revisions order the facts of one aggregate only; consumers detect gaps and rebuild from an authorized snapshot.
 */
export interface Aggregate {
  kind: string;
  id: Id;
  revision: number;
}
