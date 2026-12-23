---
kind: connector
name: stepup-local
purpose: Verifies one-time codes, or a plain yes, locally for approvals bound to a digest.
owner: core
implements_port: step-up
imports: [ports/step-up]
external: []
---

# connector-stepup-local (module)

Verifies one-time codes, or a plain yes, locally for approvals bound to a digest. It implements the `step-up` port.

## Boundary

- Owns the code check, replay protection, failure count and lockout.
- The caller authenticates the owner, checks the approval is open and acts on the result. The challenge machine belongs to domain-policy.
- Imports only its own port and Node built-ins.
- Persistence is in platform-db and the decision route in the human desk. The owner notice after a lock is still to come. The human-only setup command is in the API app.

## Interface

- `localStepUp({ seed, recoveryHashes, store, now?, monotonicNow? })` returns a `StepUp` for one owner. Supply the seed as raw bytes and the SHA-256 hashes of high-entropy recovery codes as lower-case hex. Invalid credentials throw a value-free `RangeError`. Wall time defaults to `Date.now` and drives TOTP. Elapsed time defaults to `process.hrtime.bigint()` converted to whole milliseconds. All bindings sharing a store must use the same reliable monotonic time base for its entire lifetime.
- `localConfirmation({ store, now?, monotonicNow? })` returns a `StepUp` for an owner who wants no code. Only the answer `yes` succeeds, with the method `yes`. Another answer or digest is `invalid_input` and isn't counted. A lock from wrong codes neither stops it nor ends with it. Expiry, single use and one challenge per session stay as below. The caller decides which of the two to use.
- Six ASCII digits select RFC 6238 with HMAC-SHA-1 and a 30-second step. The previous, current and next steps are eligible. Other answers are checked against recovery hashes. A successful answer consumes the matched step or recovery hash across all challenges for this owner.
- A challenge expires when either clock advances five minutes from issue. Opening a challenge removes expired entries, and the older one of the same session for the same approval. If wall time moves backwards by any amount between calls to `challenge` or `verify`, close all pending challenges before handling the call and use the corrected time as the new baseline. Keep the failure count, lock and spent credentials. A fresh challenge can be issued immediately if unlocked.
- The owner's fifth consecutive failure closes all pending challenges and blocks issue and verification for fifteen monotonic minutes. Only that result sets `notifyOwner`. Each `lockedUntil` projects the remaining duration onto current wall time in epoch milliseconds. A wall clock change cannot alter the duration. Invalid clocks or a regressing monotonic source fail closed.
- `health()` checks readiness without advancing clock readings or expiring state.
- No call logs or returns a seed, code or recovery hash.

## State

Use one `StepUpStore` per owner across calls. Its `transact` serializes issue and verification across all challenges, clock readings, failures, the lock deadline, used steps and spent recovery hashes. Commit changes together before returning even an error result, since a wrong answer spends an attempt. Discard changes on exceptions or commit failure and retry only from a fresh snapshot. Successful verification or lock expiry resets the count. Storage errors fail closed. `memoryStepUpStore()` loses its state with the process: use it for tests and for the single check during setup, never for approvals.
