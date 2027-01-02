import type { Digest } from "../common/Digest.ts";

/**
 * Choose where the agents of a project's new tickets work. Without expectedDigest nothing changes, and the answer gives the words to confirm with their digest. Sent back with that digest and the same requestId within five minutes, the same choice is made. Open tickets end where they began.
 */
export interface SwitchProjectPlaceInput {
  requestId: string;
  /**
   * In the sandbox, or directly on this computer, which has to be a Mac.
   */
  place: "sandbox" | "machine";
  /**
   * Folders that commands on this computer may read, each absolute or starting with ~/. Omit to use those of the project file. Only with machine.
   *
   * @maxItems 64
   */
  readable?: string[];
  /**
   * The project's commands on this computer. Omit to use those of the project file. Only with machine.
   */
  commands?: {
    install?: string;
    build?: string;
    test?: string;
  };
  expectedDigest?: Digest;
}
