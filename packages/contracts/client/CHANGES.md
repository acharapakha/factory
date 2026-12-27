# Client contract changes

## 1.1.0

- `setAdmission` chooses whether ready tickets start by themselves, and how many may be open at once. Only the owner can use it.
- `controlProjectLifecycle` stops a project and starts it again. The list of projects shows a stopped one as `paused`, with the revision that the command needs.
- `changeProject` asks for other Linear teams, another model, effort or kind of work of a project. Its receipt says only that the request was taken in. The list of projects shows what came of it: `requestId` is the ID of the command, and `changeOf` names the project while the change is under way and on a refused change. Such a row has neither `repository` nor `linearTeam`.
- A refused request can have the codes `ticket_open`, `project_stopped` and `custom_profiles`, and `problem.ticket` with the key of the open ticket.
- The HTTP contract documents existing secret-scan refusals for commands and project requests. Correct the input after `quarantined` (403). Retry after `scan_timeout` (504).

## 1.0.0

First release of the HTTP client, shared words, and compatibility fixtures.
