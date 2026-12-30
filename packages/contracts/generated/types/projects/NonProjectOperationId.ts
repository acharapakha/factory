/**
 * A non-project HTTP operation ID. The known set follows the published catalogue and can grow.
 */
export type NonProjectOperationId =
  | "AddOwn"
  | "ChooseNewVersion"
  | "CreateProject"
  | "GetCapabilities"
  | "GetInstanceEffectiveSettings"
  | "GetInstanceSettingsChallenge"
  | "GetMachineCommand"
  | "GetNewVersion"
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
