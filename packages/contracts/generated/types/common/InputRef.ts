import type { Digest } from "../common/Digest.ts";
import type { Id } from "../common/Id.ts";

/**
 * A caller-supplied reference to a stored object within the authenticated session's project; the host resolves it to a Ref with its project, labels and provenance.
 */
export interface InputRef {
  kind: string;
  id: Id;
  revision?: Id;
  digest?: Digest;
}
