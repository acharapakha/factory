/**
 * The answer of the public, unversioned GET /versions: the majors served per family. Frozen at major 1 like BootstrapProblem, so a client of any age can find a major it speaks.
 */
export interface VersionsResponse {
  bootstrap: 1;
  families: {
    family: string;
    /**
     * Every major served, current and deprecated ones included.
     *
     * @minItems 1
     */
    majors: number[];
    current: number;
    deprecated: number[];
  }[];
}
