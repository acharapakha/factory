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
   * Required on work-type packs and forbidden on core packs, as checked by pack-manifest-kind.
   */
  requiresCorePack?: string;
  contents: {
    /**
     * Required on core packs and forbidden on work-type packs, as checked by pack-manifest-kind.
     */
    commonDefaults?: string;
    roles?: string[];
    policyPresets?: string[];
    /**
     * @minItems 1
     */
    workTypes: string[];
  };
}
