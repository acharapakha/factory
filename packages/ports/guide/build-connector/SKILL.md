---
name: build-connector
description: Build a connector for a tool that the factory doesn't know yet, and check it. Use when the user wants the factory to work with their own tracker, agent program or code host.
---

# Build a connector

A connector is the code between the factory and one tool. Its kind is `work-source` (a tracker), `worker-runtime` (an agent program) or `code-host` (a Git host with pull requests or merge requests).

1. **Read the description of the tool**: an OpenAPI file, a schema, or a command line program with its help. Ask the user where it is if you can't find it. Don't guess what it doesn't say.
2. **Read the guide of the kind**: `connector guide <kind>`, in MCP `factory_connector_guide`. It has the interface types and a passing example for trackers and code hosts, or both worker-runtime suites with their stand-in types.
3. **Write three files** in `own/connectors/<id>/` in the factory's folder, the own layer. That folder is `FACTORY_HOME`, or `~/.factory` if it isn't set:
   - `connector.yaml` with the lines `id: <id>` and `kind: <kind>`.
   - `index.ts`, the connector. For a tracker, export a plain object named `connector` of type `WorkSourceConnector` with `id`, `title` and `open({ connectorInstanceId, allowedTeamIds, secret })`. Return the work source from `open`, using the instance ID and limiting access to the allowed teams. Keep the tool's server address as a constant in this file and keep its calls behind one small interface.
     For a code host, export a plain object named `connector` of type `CodeHostConnector` with `id`, `title` and `open({ secret })`. Return the code host with its merge-target reads. Use the same connector code for real transport and the in-memory stand-in.
     For a worker runtime, export a plain object named `connector` of type `ProviderConnector`.
     Implement `find`, `models` and `quota` without a model turn. `find` gets only `PATH` and `HOME` in the factory.
     `open` constructs a host runtime for one profile. Project setup calls it with only `ProviderProgramOptions` and reads `pins()`, so construction and pins must work with those inputs alone.
     Have `pins()` read the executable and effective start settings afresh. Return the connector ID and exact configured tool list with their versions and SHA-256 digests. For resume support, return the original `Resume` from `sessionRef(id)` and compare every field on resume.
     Call `const release = await runToken(spec.fence, signal)` and then `await release()` at turn launch. Give the token only to the program for the two loopback tool URLs in the session spec.
   - `conformance.ts`, which exports `open` for the suite, with a stand-in for the tool made from its description. The stand-in keeps everything in memory and fails the way the tool does. It never reaches the real tool. If a tracker gives out the IDs of labels and accounts itself, add `idFor(name)`: the tool's ID for a name that the suite uses, the same one each time. If one change of a ticket takes several requests, `setFault("post_commit_ambiguous", writes)` says after how many of them the reply is lost.
     For a code host, export an async `open` of type `OpenCodeHost` from the code host’s conformance entry. Give it a fresh remote and pass the supplied canary to the same connector through `secret`. The stand-in controls remote refs, pull requests, checks and lost replies, and counts actual pushes and merges.
     For a worker runtime, export an async, zero-argument `open` of type `OpenRuntime<YourValues>` and a synchronous `provider(): ConformanceProvider`.
     Use a fresh instance of the same connector code for each, with in-memory program I/O. For `open`, supply a valid spec and turn input and, with resume support, a reference the runtime already knows without a launch, and have `play` arm the next launch with the program frames for that scenario, including the exact `DECEPTIVE_TEXT` where called for. Set `resumes: false` for a runtime that refuses resume.
     Set `distinguishesDenied: false` if the program reports only success or failure for tool calls. For `mixed_tools`, the stand-in then emits the same failure for both unsuccessful calls, and the runtime reports both as `error`.
     For `provider`, supply the connector and an explicit fixture environment where `find` finds the absolute program path. Supply `signOut` and, if you implement `ask`, `failQuestion`. The stand-in's short question answers `"answer"` before that failure.
4. **Check it**: `connector check <id>`, in MCP `factory_connector_check`. The check verifies the named export and its ID before running the suite. For trackers and code hosts it reports all declared gaps, even on a pass. For worker runtimes it reports models, signed out and quota as unchecked.
5. **Correct it until it passes.** A connector has no option or switch used only by its stand-in. Fix the connector or bring the stand-in into line with the tool, then check again until every case passes. Stop only if the tool itself makes a case impossible to pass, and tell the user which case and why.
6. **Tell the user** that it passed and what the tool can't do. Their yes is needed before the factory uses it.
   For a tracker or a code host, ask the user to store any required login with `node deploy/local/factory.ts own secret <id> <name>` and say yes with `node deploy/local/factory.ts own accept <id>`. For a code host, name `connector: <id>` and `<owner>:<repository>` as `externalRepoId` in the project file, then start the factory again.
   For a worker runtime, ask the user to install the program, sign in with it, say yes with `node deploy/local/factory.ts own accept <id>`, and start the factory again. The connector's eligible models join the pool automatically.

## Names

Use the same name for the folder, the exported `connector.id` and the `id` in `connector.yaml`. Use lowercase letters, digits and hyphens, starting with `connector-` for trackers and code hosts named in a project file and beginning with a letter for worker runtimes.

## Code host check

The host must have pull requests or merge requests. Plain Git servers without them are unsupported.
Mirror the requested branch and report the commit just fetched. Before a push, `liveFacts` receives `pushedCommitTree: { commitSha, mirrorPath }` for the local mirror on the factory host, so check ancestry in `mirrorPath` against the live base commit when the remote does not have `headSha` yet. Use a compare-and-swap lease for pushes and pin every merge to the head that the owner approved.
Simulate a lost reply after the host commits a write. Reconcile through an independent read and count the writes at the remote, including repeated writes of the same commit.

Declare a gap only when the host lacks that capability or fact. Every fixture must declare the same gaps.

| In `gaps`                | Required answer                                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mergeQueue: true`       | `readQueue` still reports the live pull request and base tip. Return `enabled: false`, with `not_queued` for an open request, `merged` for a merged request or `closed` for one closed without merging. Both `enqueuePr` and `dequeuePr` return an `unsupported` error.                                      |
| `hostChecks: true`       | For any valid head, `getChecks` returns `{ headSha, overall: "none", entries: [], awaited: "ci_never_started" }`, even when asked for required checks. `liveFacts.checks_on_head` is `known` with that same summary for the requested head. The factory's current merge gate waits when there are no checks. |
| `branchProtection: true` | Return `{ status: "unknown", reason: "missing_permission" }` for `liveFacts.branch_protection`.                                                                                                                                                                                                              |
| `repoVisibility: true`   | Return `{ status: "unknown", reason: "missing_permission" }` for `liveFacts.repo_visibility`. Unknown visibility keeps check logs private.                                                                                                                                                                   |

### Give Git its login

The host-side connector gets a scoped `secret(name)` callback. Use it to read the login the owner stores with `node deploy/local/factory.ts own secret <id> <name>`. Git fetches and pushes run on the factory host. Keep mirror URLs and configuration free of credentials. For those calls, use `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null` and an empty `credential.helper`.

For HTTPS, pass the authorization header only in the Git child's environment, using `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=http.<origin>/.extraHeader` and `GIT_CONFIG_VALUE_0`. For SSH, give the Git child a private temporary key file through `GIT_SSH_COMMAND`, with the key file readable only by the owner, and delete it in `finally`. Keep the secret value out of arguments, config, logs, receipts and errors. The runner, ticket agents and their workspaces receive no host login. During the check, use only the synthetic login and in-memory transport.

## Tracker admission

Use the same gap declaration for every fixture opened by the stand-in. Declare a gap only when the tool lacks that information. The check requires the corresponding answer.

| In `gaps`               | Required answer                                                                                                                                                                                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workflowStates`        | Supply the exact native state IDs and categories the tool has, such as `open → unstarted` and `done → completed`. Return exactly that inventory.                                                                                                                                                |
| `revisionAuthor: true`  | Declare `perRevisionAuthor: false`. For tickets and comments, return `verdict: "unattributed"` with no `author` and bind the evidence to the connector instance, object and revision. Supply a port-defined `unattributedReason`. Use `edited_unverified` when no narrower reason is evidenced. |
| `teamVisibility: true`  | Return `teamVisibility: "unknown"` on successful in-scope reads.                                                                                                                                                                                                                                |
| `audience: true`        | Return `audience: "unknown"`, independently of visibility.                                                                                                                                                                                                                                      |
| `queueLabelNames: true` | Leave out `labels` on every queue ticket, including labelled tickets. When names are available, return the whole list, including `[]` for no labels, and omit it when the tool cuts it.                                                                                                         |

Supply `seedUnknownWorkflowState` when the tool can return an unfamiliar kind of status. With the `workflowStates` gap, omit the hook only when the tool cannot represent an unknown kind, as with a yes/no field. A passing check then prints “Not checked: an unknown kind of status.”

For tickets to start by themselves, expose the bound `instanceId`, include each queue ticket's native `sourceId` and current `sourceRevision`, and include the native IDs of its dependencies.
Implement `getIssueFacts(ids)` to read current identity, state, revision, archive status and relations together, without ticket text or comments.
Refuse the entire batch if any ID is missing or outside the allowed teams.
An unknown blocker stays unknown, and a queue or backlog count fetched only in part must say it is incomplete.

To write factory statuses back, implement optional `syncIssueStatus` as shown in the tracker example.
Read the ticket's ID, team, state and archive flag fresh within the connector's scope, then ask for a committed claim.
Send only the claimed state ID for a live ticket, once, and read the status back even if the write reply was lost.
Report write failures through `writeFailed` and return the fresh read for reconciliation.
The factory chooses a state from the tool's native kinds.
Without the method, tickets can still be taken and the passing check reports “Not checked: writing the status back.”

## Find a tracker team or project

To support `project add` and `project change` with `--team`, implement the optional `async find(query, { secret })` on the exported connector. Give the tracker an ID starting with `connector-`. Discovery runs before there is a project or team allowlist. Use `await secret("token")` if the tool needs a login. The user supplies it with `node deploy/local/factory.ts own secret <connector> token`. Pick a distinct `title` of 1–34 characters with no surrounding whitespace, control characters, line breaks or `: `. The user names the team with `--team "Tracker title: Team key"` and nobody edits a project file. The factory removes the prefix before calling `find`.

Search the teams or projects visible to that login. Compare the key and full name case-insensitively after Unicode NFC normalization. Read enough pages to establish whether exactly one matches. Collect partial matches as suggestions and keep the best matches first.

- One exact match after a complete search returns `{ ok: true, team: { id, key, name }, settings: { connector: this.id, connectorInstanceId, allowedTeamIds: [id] } }`. Use the tool's stable team or project ID for `id`. Construct a stable `connectorInstanceId` for the workspace or server with a prefix unique to this connector. Use the same value that `open` expects.
- A complete search with no exact match returns `{ ok: false, code: "team_not_found", matches }`. Use an empty array when there are no suggestions.
- Several exact matches, or a search cut short before uniqueness can be determined, return `{ ok: false, code: "team_ambiguous", matches }`. Include the exact matches first, then any useful suggestions if the search was cut short.
- A failed login may return `{ ok: false, code: "linear_login" }`. When the tool gives no usable answer, return `undefined`. Keep tracker errors and login values out of the result.

Each suggestion has only `key` and `name`, and the keys within the list must be distinct. A key uses 1–64 ASCII letters, digits, underscores or hyphens. A name uses 1–100 Unicode characters, with no surrounding whitespace, control characters or line separators. IDs use 1–128 ASCII letters, digits, dots, underscores, colons, tildes or hyphens, and start with a letter or digit. The whole `--team` argument, including any title, must fit in 100 characters. Keep search calls bounded and read-only.

After the user supplies any required login and accepts the connector, they can use `--team` while the factory runs. A new version of a loaded tracker takes effect at the next start.

## Code

- The folder stands alone. Use relative files and Node's own modules, and from `@acharapakha/factory-ports` only `import type`: its code isn't there to run. No packages, no `node_modules`, no links.
  For worker-runtime faults, import `RuntimeFault` by absolute path from `packages/ports/src/worker-runtime/index.ts` in the factory checkout that runs the check and the connector. They check the class identity, so a copied class will fail.
- The check gives the code no network, no environment and no other files.
- The `url` of a ticket is the page that a person opens, not the address of the API.
- Say in `capabilities()` only what the tool can do. An error never carries what the tool said: it can hold a login.

## Login

Never ask for a login, token or key in the chat, and never write one into these files. When the tracker makes a request, call `await secret("token")` to read the text of the login the user stored under that name for this connector. A worker runtime uses the login of its own program. The check uses the stand-in and needs no login.
