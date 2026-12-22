/**
 * One structured finding from checking an external system for a human step. Carries only a closed diagnosis code and an optional validated identifier; no raw text or upstream message travels in an observation. Trusted human-readable messages are rendered locally from code and target.
 */
export interface ObservationDiagnosis {
  code:
    | "missing_binding"
    | "binding_unverified"
    | "binding_failing"
    | "credential_not_updated"
    | "previous_value_still_valid"
    | "invalid_private_key"
    | "app_credentials_invalid"
    | "installation_not_found"
    | "installation_suspended"
    | "missing_permission"
    | "excessive_permission"
    | "repository_not_accessible"
    | "poc_protection_not_enforced"
    | "oauth_token_rejected"
    | "organization_mismatch"
    | "team_not_accessible"
    | "health_check_failed";
  target?: string;
}
