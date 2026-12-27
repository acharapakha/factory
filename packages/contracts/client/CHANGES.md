# Client contract changes

## 1.1.0

- `controlProjectLifecycle` stops a project and starts it again. The list of projects shows a stopped one as `paused`, with the revision that the command needs.
- The HTTP contract documents existing secret-scan refusals for commands and project requests. Correct the input after `quarantined` (403). Retry after `scan_timeout` (504).

## 1.0.0

First release of the HTTP client, shared words, and compatibility fixtures.
