// The factory's gitleaks configuration: gitleaks' default rules plus the provider token
// formats they lack. Passed to gitleaks as content (GITLEAKS_CONFIG_TOML), never as a path,
// so nothing in the scanned tree or the working folder can replace it.
//
// Rule ids are the finding kinds callers see. The run placeholder format
// (`sk-ant-oat01-PH-<runId>-<rand>`: a lowercase UUID, then 16 to 64 letters and digits)
// is allowlisted, exactly: placeholders are not secrets, and nothing looser is let through.

export const FACTORY_RULE_IDS = [
  "anthropic-oauth-token",
  "google-oauth-access-token",
  "google-oauth-refresh-token",
] as const;

export const RULES_TOML = `title = "factory platform-scan"

[extend]
useDefault = true

[[rules]]
id = "anthropic-oauth-token"
description = "Anthropic subscription OAuth token (access or refresh)"
regex = '''\\b(sk-ant-o(?:at|rt)01-[A-Za-z0-9_\\-]{20,})'''
keywords = ["sk-ant-oat01", "sk-ant-ort01"]
[[rules.allowlists]]
description = "per-run placeholders handed to sandboxes"
regexTarget = "secret"
regexes = ['''^sk-ant-oat01-PH-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[A-Za-z0-9]{16,64}$''']

[[rules]]
id = "google-oauth-access-token"
description = "Google OAuth access token"
regex = '''\\b(ya29\\.[A-Za-z0-9_\\-]{20,})'''
keywords = ["ya29."]

[[rules]]
id = "google-oauth-refresh-token"
description = "Google OAuth refresh token"
regex = '''(?:^|[^A-Za-z0-9_\\-/])(1//0[A-Za-z0-9_\\-]{20,})'''
keywords = ["1//0"]
`;
