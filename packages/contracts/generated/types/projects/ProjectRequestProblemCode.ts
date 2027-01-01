/**
 * A problem while checking or setting up a project request.
 */
export type ProjectRequestProblemCode =
  | "repository_not_found"
  | "repository_empty"
  | "package_hosts_missing"
  | "no_push_access"
  | "github_login"
  | "linear_login"
  | "team_not_found"
  | "team_ambiguous"
  | "tracker_unreadable"
  | "provider_unavailable"
  | "team_in_use"
  | "repository_in_use"
  | "name_in_use"
  | "too_many_projects"
  | "passthrough_on"
  | "project_files_invalid"
  | "factory_outdated"
  | "setup_failed"
  | "database_unavailable"
  | "ticket_open"
  | "project_stopped"
  | "custom_profiles"
  | "model_choice_unavailable"
  | "model_selection_replaced"
  | (string & {});
