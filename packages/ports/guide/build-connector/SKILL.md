---
name: build-connector
description: Build a connector for a tool that the factory doesn't know yet, and check it. Use when the user wants the factory to work with their own tracker or agent program.
---

# Build a connector

A connector is the code between the factory and one tool. Its kind is `work-source` (a tracker) or `worker-runtime` (an agent program).

1. **Read the description of the tool**: an OpenAPI file, a schema, or a command line program with its help. Ask the user where it is if you can't find it. Don't guess what it doesn't say.
2. **Read the guide of the kind**: `connector guide <kind>`, in MCP `factory_connector_guide`. It has the interface types and either a passing tracker example or both worker-runtime suites with their stand-in types.
3. **Write three files** in `own/connectors/<id>/` in the factory's folder, the own layer. That folder is `FACTORY_HOME`, or `~/.factory` if it isn't set:
   - `connector.yaml` with the lines `id: <id>` and `kind: <kind>`.
   - `index.ts`, the connector. For a tracker, export a plain object named `connector` of type `WorkSourceConnector` with `id`, `title` and `open({ connectorInstanceId, allowedTeamIds, secret })`. Return the work source from `open`, using the instance ID and limiting access to the allowed teams. Keep the tool's server address as a constant in this file and keep its calls behind one small interface.
     For a worker runtime, export a plain object named `connector` of type `ProviderConnector`.
     Implement `find`, `models` and `quota` without a model turn. `find` gets only `PATH` and `HOME` in the factory.
     `open` constructs a host runtime for one profile. Project setup calls it with only `ProviderProgramOptions` and reads `pins()`, so construction and pins must work with those inputs alone.
     Have `pins()` read the executable and effective start settings afresh. Return the connector ID and exact configured tool list with their versions and SHA-256 digests. For resume support, return the original `Resume` from `sessionRef(id)` and compare every field on resume.
     Call `const release = await runToken(spec.fence, signal)` and then `await release()` at turn launch. Give the token only to the program for the two loopback tool URLs in the session spec.
   - `conformance.ts`, which exports `open` for the suite, with a stand-in for the tool made from its description. The stand-in keeps everything in memory and fails the way the tool does. It never reaches the real tool. If a tracker gives out the IDs of labels, accounts and webhooks itself, add `idFor(name)`: the tool's ID for a name that the suite uses, the same one each time. If one change of a ticket takes several requests, `setFault("post_commit_ambiguous", writes)` says after how many of them the reply is lost.
     For a worker runtime, export an async, zero-argument `open` of type `OpenRuntime<YourValues>` and a synchronous `provider(): ConformanceProvider`.
     Use a fresh instance of the same connector code for each, with in-memory program I/O. For `open`, supply a valid spec and turn input and, with resume support, a reference the runtime already knows without a launch, and have `play` arm the next launch with the program frames for that scenario, including the exact `DECEPTIVE_TEXT` where called for. Set `resumes: false` for a runtime that refuses resume.
     Set `distinguishesDenied: false` if the program reports only success or failure for tool calls. For `mixed_tools`, the stand-in then emits the same failure for both unsuccessful calls, and the runtime reports both as `error`.
     For `provider`, supply the connector and an explicit fixture environment where `find` finds the absolute program path. Supply `signOut` and, if you implement `ask`, `failQuestion`. The stand-in's short question answers `"answer"` before that failure.
4. **Check it**: `connector check <id>`, in MCP `factory_connector_check`. The check verifies the named export and its ID before running the suite. For worker runtimes it reports models, signed out and quota as unchecked.
5. **Correct it until it passes.** Fix the connector, or the stand-in where it differs from the description. Never make the stand-in answer what the tool can't, and give the connector no option that only its stand-in uses. If the suite asks for something that the tool can't say, tell the user instead.
6. **Tell the user** that it passed, what the tool can't do, and that their yes is needed before the factory uses it.
   For a worker runtime, ask the user to install the program, sign in with it, say yes with `node deploy/local/factory.ts own accept <id>`, and start the factory again. The connector's eligible models join the pool automatically.

## Names

Use the same name for the folder, the exported `connector.id` and the `id` in `connector.yaml`. For a tracker, use it for the project's tracker `connector` setting too. Use lowercase letters, digits and hyphens, beginning with a letter for worker runtimes.

## Code

- The folder stands alone. Use relative files and Node's own modules, and from `@acharapakha/factory-ports` only `import type`: its code isn't there to run. No packages, no `node_modules`, no links.
  For worker-runtime faults, import `RuntimeFault` by absolute path from `packages/ports/src/worker-runtime/index.ts` in the factory checkout that runs the check and the connector. They check the class identity, so a copied class will fail.
- The check gives the code no network, no environment and no other files.
- The `url` of a ticket is the page that a person opens, not the address of the API.
- Say in `capabilities()` only what the tool can do. An error never carries what the tool said: it can hold a login.

## Login

Never ask for a login, token or key in the chat, and never write one into these files. When the tracker makes a request, call `await secret("token")` to read the text of the login the user stored under that name for this connector. A worker runtime uses the login of its own program. The check uses the stand-in and needs no login.
