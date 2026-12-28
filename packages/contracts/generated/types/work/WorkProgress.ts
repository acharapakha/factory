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
   * What the item waits for, when that is recorded. Absence does not mean that it waits for nothing. An approval that waits for its owner is in the inbox. reason is a code such as ci_never_started. It says what is missing when that is more than a check that still runs. Show an unknown code as it is.
   */
  waitsFor?: {
    /**
     * run_slot is a free slot for the next run, checks are those on the pull request, and code_host is a host that can't be read at the moment. approval is one given without the owner that no longer counts, after a step under it was begun, so the rest up to the merge is held. There may be no pull request yet.
     */
    kind: "run_slot" | "checks" | "code_host" | "approval" | (string & {});
    reason?: Id;
  };
}
