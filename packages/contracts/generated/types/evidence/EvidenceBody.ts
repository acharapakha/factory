import type { Ref } from "../common/Ref.ts";
import type { Text } from "../common/Text.ts";

/**
 * What an observation says: a claim and the stored objects it refers to. Every reference carries its labels, and the observation's content labels keep all of them (rule content-labels-retained).
 */
export interface EvidenceBody {
  claim: Text;
  refs: Ref[];
}
