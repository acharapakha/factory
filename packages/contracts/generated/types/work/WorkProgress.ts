import type { Id } from "../common/Id.ts";
import type { ItemId } from "../common/ItemId.ts";
import type { ProjectId } from "../common/ProjectId.ts";

/**
 * Where the change of an item stands on the code host, and what an item that has not ended waits for. All of it is read from the factory's own records, never from text that an agent wrote.
 */
export interface WorkProgress {
  projectId: ProjectId;
  itemId: ItemId;
  /**
   * none means that the factory has opened no pull request for the item and knows of none. unknown means that its records can't tell, such as after a call whose answer was lost. mergeRevision is the commit that the merge made. It is absent while no merge is recorded.
   */
  pullRequest:
    | {
        variant: "none";
      }
    | {
        variant: "unknown";
      }
    | {
        variant: "known";
        /**
         * The owner and the name of the repository.
         */
        repository: string;
        number: number;
        /**
         * Absent when the address of the code host is not known.
         */
        url?: string;
        mergeRevision?: Id;
      };
  /**
   * What the item waits for, when that is recorded. Absence does not mean that it waits for nothing. Open approvals are in the inbox. While a joined change keeps its delivery turn for a new approval, kind is approval and reason is turn_until:<UTC instant>. For checks, reason can say what is missing, such as ci_never_started. Show an unknown code as it is.
   */
  waitsFor?: {
    /**
     * run_slot is a free slot for the next run, checks are those on the pull request, and code_host is a host that can't be read at the moment. approval is one given without the owner that no longer counts, after a step under it was begun, so the rest up to the merge is held. There may be no pull request yet. With a reason that begins with turn_until, approval is instead a new one for a joined change that keeps its turn until then.
     */
    kind: "run_slot" | "checks" | "code_host" | "approval" | (string & {});
    reason?: Id;
  };
}
