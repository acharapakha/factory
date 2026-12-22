/**
 * A non-project HTTP operation ID. The known set follows the published catalogue and can grow.
 */
export type NonProjectOperationId = "GetCapabilities" | "GetMachineCommand" | "GetVersions" | (string & {});
