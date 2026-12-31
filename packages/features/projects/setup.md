# Sandbox setup at ticket admission

1. The owner sets `--tools "Java 25, Maven, gh, Postgres client"` and starts a ticket after restart.
   1. The runner reads the launch setting and checks for approval or an existing proposal.
   2. For a new request it scans the description, base facts and commands and asks one short question without tools.
   3. It builds the returned lines in the ticket build network. As uid 10001, it runs `command -v` for the names the model supplied and the programs that start project commands, including absolute paths.
      It skips checkout-relative paths such as `./gradlew` and `bin/test`. No ticket receives this image.
2. On error the owner waits for repairs or sees a refusal.
   1. The runner scans the failure and includes the last lines in the next question. A malformed answer gets fixed feedback.
   2. A third failure ends this start with the last diagnosis. Another start explicitly retries a failed setup.
   3. Unsafe text, cancellation or an unavailable model stops setup. No unsafe output goes to a model or the owner.
3. The owner reads the proposal on the refused ticket or in `project list`. Another start shows it again.
   1. The runner saves the proposal after the build succeeds. Concurrent starts share the proposal in the private project host folder.
   2. The API checks the proposal against the project file and scans it before showing it to the owner.
   3. Both views list the programs found. The model can name the wrong program or omit a tool, and the lookup says nothing about versions. Read the lines against the request before approving.
4. The owner runs `factory project change <name> --approve-setup <digest>` and starts another ticket after restart.
   1. The CLI checks the digest and sends the exact instructions the owner reviewed. The editor checks the request against the current file.
   2. The runner recognizes the description by a Dockerfile comment. The owner can edit the lines below it.
   3. Approved tickets take the normal build and pin path without a question. Changing the description invalidates the comment.

The machine covers one admission with tools. Approval is a separate owner file edit between starts.
Only a pending request can ask, only a well-formed answer can build and only a successful build can propose.
Every other cell is out of order or follows a terminal response. In particular, `checked` from reading must fail.
Replay with `statechart simulate setup.machine.json` and `approved`, `saved`, `request answer checked`,
`request answer retry invalid answer exhausted`, `request stop`, `request answer stop` or `request malformed`.

The runner socket tests exercise questions, checks, repairs and refusal with stand-ins, without a Docker daemon.
The project edit tests guard approval and replacement without the launcher.
CLI and API tests cover the owner view and wire values without a database.

```mermaid
stateDiagram-v2
  [*] --> reading
  reading --> approved: approved
  reading --> proposed: saved
  reading --> asking: request
  asking --> building: answer
  asking --> asking: invalid
  asking --> failed: malformed
  asking --> failed: stop
  building --> proposed: checked
  building --> asking: retry
  building --> failed: exhausted
  building --> failed: stop
  approved --> [*]
  proposed --> [*]
  failed --> [*]
```
