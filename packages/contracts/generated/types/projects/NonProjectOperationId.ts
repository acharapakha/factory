/**
 * A non-project HTTP operation ID. The known set follows the published catalogue and can grow.
 */
export type NonProjectOperationId =
  | "CreateProject"
  | "GetCapabilities"
  | "GetInstanceEffectiveSettings"
  | "GetInstanceSettingsChallenge"
  | "GetMachineCommand"
  | "GetVersions"
  | "IssueInstanceSettingsChallenge"
  | "ListInstanceProjects"
  | "RequestProject"
  | "UpdateMachineSettings"
  | "UpdateUserSettings"
  | "VerifyInstanceSettingsChallenge"
  | (string & {});
