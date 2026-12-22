/**
 * A registered secret scanner rule identifier, never a secret value or free text.
 */
export type ScannerRuleId =
  "anthropic-oauth-token" | "google-oauth-access-token" | "google-oauth-refresh-token" | "jwt";
