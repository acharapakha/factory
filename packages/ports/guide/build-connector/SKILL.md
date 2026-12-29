---
name: build-connector
description: Build a connector for a tool that the factory doesn't know yet, and check it. Use when the user wants the factory to work with their own tracker or agent program.
---

# Build a connector

A connector is the code between the factory and one tool. Its kind is `work-source` (a tracker) or `worker-runtime` (an agent program).

1. **Read the description of the tool**: an OpenAPI file, a schema, or a command line program with its help. Ask the user where it is if you can't find it. Don't guess what it doesn't say.
2. **Read the guide of the kind**: `connector guide <kind>`, in MCP `factory_connector_guide`. It has the types of the interface and, for `work-source`, the smallest connector that passes.
3. **Write three files** in `.factory/own/connectors/<id>/` in the user's home folder, the own layer:
   - `connector.yaml` with the lines `id: <id>` and `kind: <kind>`.
   - `index.ts`, the connector. For a tracker, export a plain object named `connector` of type `WorkSourceConnector` with `id`, `title` and `open({ connectorInstanceId, allowedTeamIds, secret })`. Return the work source from `open`, using the instance ID and limiting access to the allowed teams. Keep the tool's server address as a constant in this file and keep its calls behind one small interface.
   - `conformance.ts`, which exports `open` for the suite, with a stand-in for the tool made from its description. The stand-in keeps everything in memory and fails the way the tool does. It never reaches the real tool.
4. **Check it**: `connector check <id>`, in MCP `factory_connector_check`. For trackers, the check verifies the export and its ID before running the suite.
5. **Correct it until it passes.** Fix the connector, or the stand-in where it differs from the description. Never make the stand-in answer what the tool can't.
6. **Tell the user** that it passed, what the tool can't do, and that their yes is needed before the factory uses it.

## Names

Use the same name for the folder, the exported `connector.id`, the `id` in `connector.yaml` and the project's `connector` setting. Tracker names use lowercase letters, digits and hyphens, for example `connector-jira`.

## Code

- The folder stands alone. Use relative files and Node's own modules, and from `@acharapakha/factory-ports` only `import type`: its code isn't there to run. No packages, no `node_modules`, no links.
- The check gives the code no network, no environment and no other files.
- Say in `capabilities()` only what the tool can do. An error never carries what the tool said: it can hold a login.

## Login

Never ask for a login, token or key in the chat, and never write one into these files. When the tracker makes a request, call `await secret("token")` to read the text of the login the user stored under that name for this connector. The check uses the stand-in and needs no login.
