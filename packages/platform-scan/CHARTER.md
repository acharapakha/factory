---
kind: platform
name: scan
purpose: "Deterministic secret scanning: a pinned gitleaks on stdin, and exact matching of values the caller holds."
imports: [kernel]
external: []
---

# platform-scan (platform)

One deterministic answer to "does this contain a secret", used wherever content crosses a boundary: pushes, outbound messages, journals, artifacts, proxied responses. It runs a pinned gitleaks release on stdin with the factory's rules, and matches values the caller holds (real tokens, contained secrets) in their common encodings. Findings say where and what kind, never the value.

## Boundary

- **Owns:** the factory rules (gitleaks' defaults plus provider token formats), the gitleaks pin (version and checksums), the scan and exact-match functions, the finding and error shapes, the limits.
- **Does not own:** what happens on a finding (the caller blocks, quarantines or reports); installing the binary where production runs it (the runner image); the values `scanExact` is given (the caller's secret store).
- **May import:** `kernel`; Node's built-in modules. gitleaks is a pinned release binary run as a child process, not an npm dependency (a standard scanner, used directly).

## Interface

- `openScanner({ binaryPath, limits? }): Promise<Result<Scanner, ScanError>>`
  - `binaryPath` is absolute, with no link anywhere on it, and names a regular file whose SHA-256 is `GITLEAKS.targets[<platform>-<arch>].binarySha256`. Anything else is refused (`binary-is-link`, `binary-checksum-mismatch`, …). Only darwin and linux on arm64 and x64 are pinned.
  - `Scanner.scan(bytes): Promise<Result<readonly Finding[], ScanError>>`. Same bytes, same findings, in the same order (line, column, rule). Each scan first checks that the binary is still the file that was hashed (`binary-changed`). That check and the start of the process are separate steps, so it catches a replaced binary, not a racing swap: whoever can write the binary's folder controls the scanner anyway.
  - `Finding` is `{ kind: "rule", rule, startLine, startColumn, endLine, endColumn }`: the gitleaks rule id and its location as gitleaks reports it. The report is read redacted and only these fields are kept.
- `scanExact(bytes, values): Result<readonly ExactFinding[], ExactError>`, pure and synchronous.
  - Finds each value raw, base64 and base64url (at any byte alignment inside a larger encoded text), hex (either case) and URL-encoded (the `encodeURIComponent` form and the form encoding of `URLSearchParams`, with `+` for space; escapes in either case).
  - `ExactFinding` is `{ kind: "exact", value, encoding, offset }`: the value's index in `values`, the encoding and the byte offset. A match two encodings share is reported once, under the first in `ENCODINGS`. Errors name values by index.
  - Values shorter than `MIN_VALUE_BYTES` (8) are refused: they would match by chance.
- `GITLEAKS` (the pin), `gitleaksTarget(platform, arch)`, `FACTORY_RULE_IDS`, `DEFAULT_LIMITS`, `LIMIT_CEILINGS`, `EXACT_LIMITS`, `ENCODINGS`.
- `scripts/fetch-gitleaks.ts` downloads the pinned archive for this machine into `.cache/` (gitignored), checks the archive and the binary against the pin, and prints the binary's path. The `test` script runs it first.

### Rules

gitleaks' default rules, plus:

| Rule                         | Provider form                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| `anthropic-oauth-token`      | claude subscription OAuth token, access (`sk-ant-oat01-`) or refresh (`sk-ant-ort01-`) |
| `google-oauth-access-token`  | agy (Google login) access token (`ya29.`)                                              |
| `google-oauth-refresh-token` | agy (Google login) refresh token (`1//0`)                                              |

codex's ChatGPT login tokens are JWTs and are found by gitleaks' default `jwt` rule. The per-run placeholder `sk-ant-oat01-PH-<runId>-<rand>` is allowlisted exactly, with `<runId>` a lowercase UUID and `<rand>` 16 to 64 letters and digits: sandboxes hold it, and it is not a secret. Anything looser that starts the same way is a token.

### Running gitleaks

- `gitleaks stdin` with the rules passed as content (`GITLEAKS_CONFIG_TOML`), an empty environment otherwise, and an empty temporary working folder, so no config, ignore file or proxy setting from the caller or the input applies.
- `--ignore-gitleaks-allow`: untrusted input cannot exempt itself with a `gitleaks:allow` comment.
- `--redact=100`, report on stdout as JSON; stderr is discarded. No error carries engine output.
- gitleaks reads nothing but stdin and makes no network call; the tests prove the same findings come back inside an OS sandbox that denies network.

### Limits

Every scan is bounded; a bound that is hit fails the scan, it never truncates it.

- `scan`: input size (`maxInputBytes`, default 8 MiB), wall time (`timeoutMs`, default 15 s, then the engine is killed), report size (`maxReportBytes`, default 4 MiB), decoding depth (`maxDecodeDepth`, default 2; archives are never opened). Each can be lowered, or raised up to `LIMIT_CEILINGS`.
- `scanExact`: input 8 MiB, 64 values of at most 4096 bytes each, 1000 findings.

## State

none (the binary identity checked at open is kept by each `Scanner`)
