---
kind: feature
name: session
purpose: Scan complete session output on the host before release.
owner: core
external: []
entries: ["./activities/host"]
host_activities:
  imports: [kernel, platform-scan, ports/secret-store, ports/worker-runtime]
---

# feature-session (feature)

The session host checks each complete output before any content leaves private staging.

## Boundary

- **Owns** buffering, exact scans, withholding, private quarantine and the content-free result.
- **Uses** the worker runtime's validated events, the secret store's list and get operations, platform-scan and kernel results.
- **Relies on** trusted host composition to bind the project and run, provide current and rotated credentials, keep content under its original access controls and open a secret incident. The host has no database access.

## Interface

`./activities/host` exports `handleOutput(host, input)` and its host and input types.

- Supply one complete runtime stream for a transcript. Only assistant text contributes bytes. For a journal, artifact or log, supply the expected byte length and all writes for that payload. The exact scanner's input limit applies to the whole payload.
- The host reads only values under `contained/<projectId>/`. The project must fit one secret name segment. After these reads, `activeValues` supplies all current provider values, earlier values from the same interval and the run bearer. Every batch must pass `scanExact`.
- Only the bound content sink receives clean transcript, journal or artifact bytes. Log text stays private. The result carries only kind and byte count or a fixed failure code.
- A match, missing values, failed scan, overflow or incomplete input withholds release. The host quarantines the staged source privately, receiving only the bytes buffered so far, and requests containment with the reason even if quarantine fails. Sink errors are fixed codes.

## State

No persistent state. One bounded buffer per call.
