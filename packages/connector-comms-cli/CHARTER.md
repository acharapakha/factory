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

Implements the `comms` port for the command line. A notice is a fixed marker that names one desk entry revision; the person reads the entry itself through the project API, whenever a client next connects. It exists so an owner without any chat product still gets every notice.

## Boundary

- **Owns:** the CLI's capabilities and effect declaration, the marker and its digest, the delivery reference, and the comparison of the binding, the notice and an observation with the pinned operation.
- **Does not own:** desk entries, the durable operation and its retries, reach (policy computes it), the binding store, or the client that reads entries. It has no write grant, storage, shell or outbound transport.
- **May import:** `contracts`, its own port and Node's built-in modules.

## Interface

- `cliComms({ target, observe }): Comms<CliBody>` serves the one binding revision `target` names; a malformed identifier throws a `RangeError` that does not repeat it. `observe` is required and is called afresh for every health check, live-facts read, send and probe; a rejection counts as unreadable.
- `CliBody` is the contract's `Content` envelope around a `DeskBody`. The plain text travels beside it in the notice.
- `CliBinding` is what `observe` returns: whether the binding is enabled, its current target and its live facts.
- `capabilities()`: no buttons, threads, rich content or push; 1 MiB of UTF-8 plain text; tier T1 with a `project_inert` floor. `live_facts` names the audience, the recipient's egress and the triggered executors, so policy treats any of them as unknown when it is missing. The connector itself refuses facts that are missing, malformed or not declared. An absence is never authoritative.
- `render` validates the destination, both label sets, the closed envelope and the inline body, then runs the contract rules once with the bound project. An approval must name the notice's own entry and revision. Its view's and evidence's provenance is carried along.
- `send` rebuilds the marker from the operation and compares it with the notice given, then observes the binding. It dispatches nothing: the entry is already where the person reads it. So it never answers `uncertain`.
- `probe` answers with contract-valid `ProbeResult` or `ProbeFailure` values. It fails while the binding is disabled, changed or not proven safe.

## Threat model

A marker is shown unasked, on a terminal that runs escape sequences and may open links. It is therefore built from validated identifiers alone and never from notice text. Notices about approvals need no approval of their own only while they reach one owner inside the project; every unproven or changed fact therefore refuses. Errors hold fixed codes, never content.

## State

None beyond its own frozen target, which it never hands out. `send` and `probe` copy the declared fields of their arguments before they read the binding, and every answer follows from those copies and a fresh observation.
