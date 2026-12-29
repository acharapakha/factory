---
name: build-connector
description: Build a connector for a tool that the factory doesn't know yet, and check it. Use when the user wants the factory to work with their own tracker or agent program.
---

# Build a connector

A connector is the code between the factory and one tool. Its kind is `work-source` (a tracker) or `worker-runtime` (an agent program).

1. **Read the description of the tool**: an OpenAPI file, a schema, or a command line program with its help. Ask the user where it is if you can't find it. Don't guess what it doesn't say.
2. **Read the guide of the kind**: `connector guide <kind>`, in MCP `factory_connector_guide`. It has the interface types, the smallest passing tracker, and the provider suite with the `ConformanceProvider` stand-in type.
3. **Write three files** in `own/connectors/<id>/` in the factory's folder, the own layer. That folder is `FACTORY_HOME`, or `~/.factory` if it isn't set:
   - `connector.yaml` with the lines `id: <id>` and `kind: <kind>`.
   - `index.ts`, the connector. For a tracker, export a plain object named `connector` of type `WorkSourceConnector` with `id`, `title` and `open({ connectorInstanceId, allowedTeamIds, secret })`. Return the work source from `open`, using the instance ID and limiting access to the allowed teams. Keep the tool's server address as a constant in this file and keep its calls behind one small interface.
     For a worker runtime, export a plain object named `connector` of type `ProviderConnector`.
     Its `open` receives the absolute `program`, `profile` with model and effort, `tools` and the `runToken` callback.
     When opening a run it also receives `provider`, `providerAccountRef`, `checkFolder` and `onHostTool`.
     Return a `WorkerRuntime` with `pins(signal?)` giving `provider`, `adapterVersion`, `cliVersion`, `cliDigest`, `configDigest` and `expectedTools`.
     With resume support, also supply `sessionRef(id)` with the native session ID, project, assignment, prompt digest and program pins.
   - `conformance.ts`, which exports `open` for the suite, with a stand-in for the tool made from its description. The stand-in keeps everything in memory and fails the way the tool does. It never reaches the real tool. If a tracker gives out the IDs of labels, accounts and webhooks itself, add `idFor(name)`: the tool's ID for a name that the suite uses, the same one each time. If one change of a ticket takes several requests, `setFault("post_commit_ambiguous", writes)` says after how many of them the reply is lost.
     For a worker runtime, export `open` for the runtime suite and `provider(): ConformanceProvider` for `providerConformance`.
     Set up a fresh stand-in on each call.
4. **Check it**: `connector check <id>`, in MCP `factory_connector_check`. The check verifies the named export and its ID before running the suite. For worker runtimes it reports models, signed out and quota as unchecked.
5. **Correct it until it passes.** Fix the connector, or the stand-in where it differs from the description. Never make the stand-in answer what the tool can't, and give the connector no option that only its stand-in uses. If the suite asks for something that the tool can't say, tell the user instead.
6. **Tell the user** that it passed, what the tool can't do, and that their yes is needed before the factory uses it.

## Names

Use the same name for the folder, the exported `connector.id`, the `id` in `connector.yaml` and the project's `connector` setting. Tracker names use lowercase letters, digits and hyphens, for example `connector-jira`.

## Code

- The folder stands alone. Use relative files and Node's own modules, and from `@acharapakha/factory-ports` only `import type`: its code isn't there to run. No packages, no `node_modules`, no links.
- The check gives the code no network, no environment and no other files.
- The `url` of a ticket is the page that a person opens, not the address of the API.
- Say in `capabilities()` only what the tool can do. An error never carries what the tool said: it can hold a login.

## Login

Never ask for a login, token or key in the chat, and never write one into these files. When the tracker makes a request, call `await secret("token")` to read the text of the login the user stored under that name for this connector. A worker runtime uses the login of its own program. The check uses the stand-in and needs no login.
