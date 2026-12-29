---
kind: platform
name: scan
purpose: "Deterministic secret scanning: a pinned gitleaks on stdin, and exact matching of values the caller holds."
imports: [kernel]
entries: [".", "./engine"]
external: []
---

# platform-scan (platform)

One deterministic answer to "does this contain a secret", used wherever content crosses a boundary: pushes, outbound messages, journals, artifacts, proxied responses. It runs a pinned gitleaks release on stdin with the factory's rules, and matches values the caller holds (real tokens, contained secrets) in their common encodings. Findings say where and what kind, never the value.

## Boundary

- **Owns:** the factory rules (gitleaks' defaults plus provider token formats), the gitleaks pin (version and checksums), scanning, exact matching and scoped extraction for containment, the finding and error shapes, the limits.
- **Does not own:** what happens on a finding (the caller blocks, quarantines or reports); installing the binary where production runs it (the runner image); the values `scanExact` is given (the caller's secret store).
- **May import:** `kernel`; Node's built-in modules. gitleaks is a pinned release binary run as a child process, not an npm dependency (a standard scanner, used directly).

## Interface

- `openScanner({ binaryPath, limits? }): Promise<Result<TrustedScanner, ScanError>>`
  - `binaryPath` is absolute, with no link anywhere on it, and names a regular file whose SHA-256 is `GITLEAKS.targets[<platform>-<arch>].binarySha256`.
    Anything else is refused (`binary-is-link`, `binary-checksum-mismatch`, …).
    Only darwin and linux on arm64 and x64 are pinned.
    Tests can supply an engine stand-in or substitute the runner while still checking the pinned binary.
  - Every open checks for a regular file before opening it without waiting, then verifies its hash through a descriptor that refuses a link. The first scan writes a private executable and closes its folder for writing (both mode 0500). Every scan and extraction verifies that copy against the pin again before running it in a fresh working directory, recreating a missing copy once from the verified bytes. A process running as the same user can still modify or replace the copy. Replacing the original has no effect.
  - `Scanner.scan(bytes, signal?): Promise<Result<readonly Finding[], ScanError>>`. Same bytes, same findings, in the same order (line, column, rule). Aborting the signal stops the child and returns `aborted`.
  - `Finding` carries the rule id and location from the redacted report. The trusted scanner adds `scanDigest`, a SHA-256 digest of the engine version, rules, decode depth and complete input. Keep it with the audited finding. Scan-only callers can still use findings without it.
  - `TrustedScanner` extends `Scanner` with `extractSecret(bytes, finding, consume): Promise<Result<void, ScanError>>` for containment only. It checks the digest and runs the same engine on the audited bytes. Only matches with the requested rule and all four coordinates count. Identical captures count once. A missing or mismatched digest, no matching capture, an empty capture or conflicting captures give `extraction-refused`.
  - Before calling the trusted consumer, the scanner clears its input copy and report and removes the temporary folder. Only the captured bytes remain in a fresh `Uint8Array`. The consumer owns its deadline and must not transfer the buffer. The scanner waits for the write to settle before clearing the array. A transfer prevents clearing and gives `consume-failed`, as does a throw, rejection or unsuccessful store result. Neither the consumer's result nor its error leaves the scanner. The caller owns the audited read and storage. For an exact finding the caller already holds the value.
- `exceedsDecodeDepth(bytes): boolean`, pure and synchronous: whether these bytes, taken alone, exceed the default decoding depth or budget. It says nothing about a larger text that they are part of.
- `scanExact(bytes, values): Result<readonly ExactFinding[], ExactError>`, pure and synchronous.
  - The input is decoded to canonical views, and each value is searched raw in the input and in every view, rather than each value's encodings being listed. The views: base64 and base64url runs (at each of the four character alignments, wrapped lines joined across LF or CRLF and indentation), hex runs (any case, either digit alignment), and runs of URL characters holding a percent escape (escapes in any case, partly or wholly encoded, `+` kept and as a space). Printable views are decoded again, up to `EXACT_DECODE_DEPTH` (2) layers, so URL-encoded base64 is found too.
  - `ExactFinding` is `{ kind: "exact", value, encoding, offset }`: the value's index in `values`, `raw` or the outermost encoding, and the byte offset in the input where the match or its encoded form starts. A value found at one offset under several encodings is reported once, under the first in `ENCODINGS`. Errors name values by index.
  - Pass a value as `{ asciiCaseInsensitive: text }` to ignore ASCII letter case in the input and decoded views. Strings and bytes match exactly.
  - Values shorter than `MIN_VALUE_BYTES` (8) are refused: they would match by chance.
- `GITLEAKS` (the pin), `gitleaksTarget(platform, arch)`, `FACTORY_RULE_IDS`, `DEFAULT_LIMITS`, `LIMIT_CEILINGS`, `EXACT_LIMITS`, `EXACT_DECODE_DEPTH`, `ENCODINGS`.
- `./engine`: `runEngine(run, start?)`, which runs an executable with bytes on stdin under a time and output limit.
  `openScanner` runs gitleaks through it; the optional start function supplies the process streams and lifecycle.
  Callers scan through `openScanner`.
  Any failure fails the run: a timeout, too much output, a spawn error, a non-zero exit, or stdin not fully written (`stdin-failed`: the engine stopped reading, so what it scanned is partial).
- `scripts/fetch-gitleaks.ts` puts the pinned release for this machine in `.cache/` (gitignored; `PLATFORM_SCAN_CACHE` overrides it, for tests) and prints the binary's path.
  It checks the archive and the binary against the pin, unpacks the archive in-process (no `tar` from `PATH`), refuses a link anywhere in the cache, and reuses a verified archive it already holds.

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
- Scans use `--redact=100` and JSON on stdout. The extraction template filters by rule and coordinates and compares captures inside gitleaks. It writes only the byte count and the single unambiguous raw capture to a private pipe. The scanner verifies the length and clears the report. Both runs discard stderr. No error carries engine output.
- gitleaks reads nothing but stdin and makes no network call.

### Limits

Every scan is bounded; a bound that is hit fails the scan, it never truncates it.

- `scan`: input size (`maxInputBytes`, default 8 MiB), wall time (`timeoutMs`, default 15 s, then the engine is killed), report size (`maxReportBytes`, default 4 MiB), decoding depth (`maxDecodeDepth`, default 2; archives are never opened). Each can be lowered, or raised up to `LIMIT_CEILINGS`.
- Decoding depth fails closed: before gitleaks runs, the input is decoded as `scanExact` decodes it, one layer past `maxDecodeDepth`. If any segment there is still printable text, the scan fails as `decode-depth-exceeded` instead of passing what gitleaks would not have looked into.
- Decoded views may hold 8 times the input plus 1 MiB in all; past that, `decode-budget-exceeded`.
- `scanExact`: input 8 MiB, 64 values of at most 4096 bytes each, 1000 findings.

## State

The process shares one private copy of the pinned program and removes it on normal exit. Each scan removes its separate workspace before returning.
