/**
 * Put an entry into the owner's own layer, with the text of its files. It replaces an earlier entry of the same kind and name. The own layer itself checks the kind, the name, the paths and the sizes, and says in one sentence what is wrong.
 */
export interface AddOwnInput {
  /**
   * The answer repeats it.
   */
  requestId: string;
  /**
   * instruction, skill, work-type, tool or connector.
   */
  kind: string;
  name: string;
  files: {
    /**
     * The path inside the entry.
     */
    path: string;
    content: string;
    executable?: boolean;
  }[];
  why: string;
}
