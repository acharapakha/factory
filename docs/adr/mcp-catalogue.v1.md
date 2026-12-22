---
id: ADR-0028
feature: mcp-catalogue
version: 1
status: accepted
date: 2026-12-22
repos: [factory]
supersedes: null
superseded_by: null
related: [ADR-0010, ADR-0011, ADR-0012, ADR-0013, ADR-0018, ADR-0023, ADR-0024, ADR-0027, ADR-0029, ADR-0030, ADR-0032]
knowledge_links: []
---

# ADR-0028: One versioned MCP catalogue, filtered at discovery and checked again on every call, with each tool flagged `outage_safe`

Source: architecture review, 2026-12.

## Context

Agents act on the factory only through MCP tools served by the gateway, the only door out of the sandbox. Each tool reads or moves content, so each one must carry its scope, identity, label and reach rules. Some agent abilities, such as web access, are native to the harness and never pass through MCP. Some operations must never be callable by an agent at all.

The review found tools without declared reach or identity, an approval tool an agent could use to open approvals, and no way to tell which tools may run while the policy store is down.

## Decision

- **Endpoint.** A versioned MCP endpoint behind the gateway. Streamable HTTP is the default transport; a local stdio bridge may implement the same contract.
- **Discovery.** `initialize` negotiates the protocol and the catalogue version. `tools/list` returns the intersection of the session assembly, role, project, assignment, current policy and identity scopes.
- **Discovery is not authority.** A direct call to a hidden tool is rejected, and every call passes the per-call check. A session pins its negotiated schema versions; live tightening can revoke a capability at once.
- **Entry metadata.** Each tool declares its input and result schemas, owner, permitted actors, required scope, identity rule, effects, label handling, possible reach, failure alternatives, compatibility version and `outage_safe: boolean` (default `false`). Names are stable within a catalogue major (ADR-0011).
- **Rule letters** used in the catalogue:

| Letter | Meaning                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------- |
| R      | Repeatable read; no business-state change (access audit and label propagation still apply)        |
| T      | Gateway allocation and staging under `RequestIdentity`, made durable by the fenced turn commit    |
| C      | A scoped `commandId` and receipt (ADR-0027)                                                       |
| O      | A logical operation key and step receipts (ADR-0023)                                              |
| L      | Sender and input labels inherited, stored and propagated (ADR-0012)                               |
| D      | Stored data passes `presentationCheck` before disclosure, nested content included                 |
| F      | Final destination rendering, live reach check and any approval, at the effect boundary (ADR-0013) |

- Every tool also requires project isolation (ADR-0018). Run calls require a current fence (ADR-0005).
- **v1 tools:**

| Tools                                                                                 | Owner                                          | Identity                               | Labels                    | Reach                                 |
| ------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------- | ------------------------- | ------------------------------------- |
| `pipeline_send`, `pipeline_ask`, `pipeline_read`                                      | `messaging`                                    | T (send, ask); R peek (read)           | L, D; F to release an ask | `local` or `project_inert` (ADR-0024) |
| `check_in`                                                                            | `check-in`                                     | T, one report per trigger and revision | L                         | `local`                               |
| `get_work_context`, `evidence_read`, `knowledge_search`, `usage_get`                  | `context`, `accounting`                        | R                                      | D (L too for search)      | `local` or `project_inert`            |
| `record_evidence`                                                                     | `context`, through the gateway                 | host evidence ID and digest (ADR-0032) | L, `reported`             | `local`; `outage_safe: true`          |
| `propose_edit`                                                                        | `context`                                      | C, entry and revision                  | L, D, F                   | `local` proposal                      |
| `lease_acquire`, `lease_renew`, `lease_release`, `lease_queue_position`, `lease_list` | `resources`                                    | C, or R for reads                      | L or D                    | `local`                               |
| `lease_force_release`, `resource_register`                                            | `resources`, human owner or administrator only | C                                      | L, F                      | `local`, hooks checked separately     |
| `request_approval`                                                                    | `human-desk`                                   | R                                      | D                         | `local`                               |
| `request_human_step`                                                                  | `human-desk`                                   | C, logical step                        | L, F                      | authorized channel                    |
| `propose_git_push`, `propose_open_pr`, `propose_artifact_publish`, `propose_deploy`   | `broker`                                       | C + O                                  | L, F                      | up to `outside`                       |
| `propose_plan_publication`                                                            | `intake`                                       | C + O, node and edge keys              | L, F                      | work-source destination               |
| `propose_release`                                                                     | `promotion`, scope `releases.propose`          | C + O                                  | L, F                      | `local` proposal                      |

- **Proposals, not effects.** A `propose_*` tool records an intent and returns `ProposalReceipt {proposalId, operationId?, disposition, approvalRef?, permittedNextSteps[]}`. Broker activities execute authorized effects. No tool chooses a connector, a network destination or a free action string.
- **`request_approval` only reads** an approval that the authorization machine already routed (ADR-0029). It cannot open one, choose an approver, set a scope, change the text or notify anyone.
- **Never given to an agent:** `lease_force_release`, unrestricted settings writes, approval issuance, promotion, direct merge, credential access. Human and administrator tools are absent from run discovery; a human on MCP gets the same operation as the public API.
- **Harness-native and workflow-only operations:**

| Operation                 | Surface                              | Enforcement                                                                                      |
| ------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `web_fetch`, `web_search` | Harness-native, no MCP tool          | Compiled egress rules at the proxy, outside reach, live revocation at the next egress connection |
| `contract_amendment`      | Workflow-only, `pipeline`            | Previous digest, protected scope, independent validator, rerun evidence, gate                    |
| PR or tracker comment     | Workflow-only effect class, `broker` | Typed proposal from the owning workflow, rendering, live audience check, approval, receipt       |

- Web access stays an effect declaration although it has no tool. Workflow-only classes have no agent escape hatch: an agent finding may feed the owning workflow but grants no execution authority.
- **Outage flag.** `outage_safe` is the catalogue's only input to the policy-outage rule, which ADR-0030 owns and states. In v1 only `record_evidence` is marked `true`; every other tool above is `false`. A tool without the flag gets `POLICY_STORE_UNAVAILABLE` during an outage. `record_evidence` then answers `buffered` or `unavailable` (ADR-0032).

## Alternatives considered

- **Discovery as the access control.** Rejected: a hidden tool can still be called by name, and policy changes after discovery.
- **An agent tool that opens approvals.** Rejected: the agent could choose the approver, the scope or the wording shown to the human.
- **MCP tools for web fetch and search.** Rejected for v1: the harness already provides them; enforcement sits at the egress proxy.
- **Inferring outage safety at run time.** Rejected: a declared, reviewed flag is checkable in CI; inference is not.

## Consequences

- A new tool cannot ship without full metadata, and it defaults to unavailable during an outage.
- Agents see fewer tools than humans; human-only operations need the API or an authenticated human MCP session.

## Seam or foundational

Foundational: the catalogue rules, the per-call check, the closed agent surface and the outage flag. The transport is replaceable (Streamable HTTP by default, a stdio bridge for local use); no setting selects it.

## How it's enforced and tested

- The `contracts` CI job's catalogue gate (ADR-0010): every tool has input, output, scope, identity, owner, label, reach and `outage_safe` metadata. Hidden direct calls fail.
- Acceptance: `request_approval` returns only an existing permitted approval and cannot pick approver, body, scope or notification; a hidden tool called by name is rejected; a tightening between discovery and call denies the call. Outage behaviour is tested under ADR-0030.
- **UNVERIFIED:** that generated MCP schemas keep tagged unions, nullable versus absent fields and closed inputs. Settled by ADR-0010's round-trip fixture through MCP with real clients.
- **Open (ADR-0030):** whether a tool reading committed run state from a local replica could ever be `outage_safe`. v1 says no.
