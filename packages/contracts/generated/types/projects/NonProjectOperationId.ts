/**
 * A non-project HTTP operation ID. The known set follows the published catalogue and can grow.
 */
export type NonProjectOperationId =
  | "AddOwn"
  | "CreateProject"
  | "GetCapabilities"
  | "GetInstanceEffectiveSettings"
  | "GetInstanceSettingsChallenge"
  | "GetMachineCommand"
  | "GetVersions"
  | "IssueInstanceSettingsChallenge"
  | "ListInstanceProjects"
  | "ListOwn"
  | "RequestProject"
  | "UndoOwn"
  | "UpdateMachineSettings"
  | "UpdateUserSettings"
  | "VerifyInstanceSettingsChallenge"
  | (string & {});
