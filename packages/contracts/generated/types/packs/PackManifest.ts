/**
 * The pack identity, core compatibility requirement and relative paths to its data.
 */
export interface PackManifest {
  schemaVersion: 1;
  packId: string;
  version: string;
  kind: "core" | "work_type";
  description: string;
  /**
   * Required only for a work-type pack.
   */
  requiresCorePack?: string;
  contents: {
    commonDefaults?: string;
    roles?: string[];
    policyPresets?: string[];
    /**
     * @minItems 1
     */
    workTypes: string[];
  };
}
