---
kind: connector
name: comms-cli
purpose: Delivers pull-only owner notices as content-free availability markers for the CLI client.
owner: core
implements_port: comms
imports: [contracts, ports/comms]
external: []
---

# connector-comms-cli (module)

Implements the `comms` port for the pull-only CLI channel. It renders a fixed, content-free availability marker for an already committed desk entry revision so disconnected CLI clients retrieve the full presentation through authorized project reads.

## Boundary

- **Owns:** CLI capability and `owner_notice` effect declaration, live binding and project-boundary fact reporting, deterministic canonical UTF-8 `{ entryId, revision }` marker rendering with monotonic label and provenance joining, 1 MiB UTF-8 plain-detail size enforcement, per-step tuple pinning, and fresh observation-backed probe classification.
- **Does not own:** desk storage, command receipts, policy reach evaluation, dispatch retry scheduling, channel binding storage, or client HTTP/SSE polling. Holds no database write grant, file-system store, shell execution, or outbound push transport, and never sends on its own.
- **May import:** `contracts`, its own port (`ports/comms`), and Node built-in modules.

## Interface

- `cliComms(options: CliCommsOptions): Comms<DeskBody>` constructs a pull-only CLI channel connector bound to one `projectId`, `bindingId`, `bindingRevision`, `targetRef`, and `ownerId`. Invalid identifiers throw a value-free `RangeError`.
  - `readBindingState` optionally supplies uncached live binding enablement, revision, owner, and boundary facts; `onSend` is an optional test seam for simulating mid-send disablement or lost acknowledgements.
- `capabilities()` declares `port: "comms"`, `connectorId: "connector-comms-cli"`, `buttons: false`, `threads: false`, `richContent: false`, `push: false`, `maxBytes: 1_048_576` (`CLI_MAX_PLAIN_BYTES`), and the `owner_notice` `EffectDeclaration` (`tier: "T1"`, `reach_floor: "project_inert"`, `shipping: false`, `caller_controlled: []`, `live_facts: ["audience", "triggers_executor"]`, `absenceAuthoritativeAfter: "never"`).
- `health()` checks live binding readiness without mutating state and reports `ok` or content-free `unavailable`.
- `liveFacts(target)` enforces enabled-binding, owner, and binding-revision preconditions outside `live_facts`, verifies the target against the project boundary, preserves observed facts when another probe times out (`"unknown"`), and never supplies `reach`.
- `render(destination, notice, labels)` validates closed `Destination`, `Labels`, and `DeskBody` inputs, enforces inert owner-only destinations and the 1 MiB UTF-8 plain-text limit without truncation, joins all input and nested labels and provenance monotonically, and outputs only the canonical UTF-8 `{ entryId, revision }` JSON marker (`CLI_MARKER_CONTENT_TYPE`, `CLI_RENDERER_REVISION`) with its SHA-256 byte digest.
- `send(input)` rechecks live enablement, owner recipient, target, labels, and exact canonical marker digest before returning deterministic `cliDeliveryRef(...)`; identical replays return the same reference while drift or tuple changes fail closed as `conflict`.
- `probe(input)` compares the broker's fresh protected `observation` against the bound target, call keys, input digest, and canonical marker digest, never accepting a cached render as proof. Returns `present_matching`, `present_conflicting`, non-authoritative `absent`, or `ProbeFailure` when unreadable or disabled.

## Threat model

Automatic notifications, terminal previews, and markers must never disclose untrusted or sensitive project text, inject terminal escape or bidirectional control sequences, trigger remote fetches, or require recursive approval to notify about an approval. Rendering only canonical server `{ entryId, revision }` identifiers keeps the channel representation inert while still checking complete plain-detail size and monotonic labels before dispatch. Because the connector holds no database grant, probing trusts only fresh broker-supplied observations and treats access loss or disabled bindings as `ProbeFailure` rather than absence.

## State

Per-instance in-memory map of dispatched step and notice tuples (`stepKey` and `noticeKey`) used to detect conflicting replays within a worker lifetime. Durability lives in the committed desk entry and broker step evidence; a restarted instance reconciles ambiguous calls through `probe` from fresh observations alone.
