# Choosing when to change the factory version

| Trigger        | Owner flow                                                                | Data flow                                                                                                                         |
| -------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| New main       | 1. See version and titles. 2. Choose when.                                | 1. API checks push suites. 2. Save newer green head even during a wait. A failed look adds a warning and leaves the target alone. |
| Now            | Choose now. Running agents are interrupted twice within a minute or two.  | 1. Verify channel and installation ownership. 2. Save due without a pause.                                                        |
| Once idle      | See up to ten ticket keys and how many others stay open.                  | 1. Save pause. 2. Read after in-flight starts under each project lock. A ticket resumed before the launcher begins counts again.  |
| Change of mind | 1. Cancel or choose now. 2. See starts resume.                            | 1. Replace the choice atomically. 2. API and workers admit according to the original project policy.                              |
| Restart        | 1. Return to the same wait or see the result. 2. Choose again on failure. | 1. Compare target ancestry before starts. 2. Clear the choice on success or rollback. An unreadable choice loads as failed.       |

The transition tests cover decisions and recovery. The API tests exercise authorization and real private files with stand-ins for Git and GitHub.
Terminal tests check the commands and tool boundary. Only database isolation tests can establish lock behavior.
Every missing table entry is a rejection. Startup is sent only with a target, idle only while waiting and began only by the launcher.
Repeating `once-idle` keeps the wait or the due notice. Switching from `now` to `once-idle` pauses starts and checks the tickets again.
The wait counts only agents at work and changes being merged. All other open tickets go on after the update.
The answer lists the tickets of one project, because clients refuse rows of several. Its sentence names those of all projects.
If the ticket list cannot be read, a `once-idle` update returns from `due` to `waiting`.

The checkout launcher watches `new-version.json` after startup. The launcher and API open the same temporary file for exclusive creation, compare the saved state and rename the complete file into place. A new launcher clears an unfinished write under the start lock before the API starts.
The launcher takes `due` once, saves `updating` with the choice and commit, and calls `factory.ts update <commit> --hand-back`.
Only `once-idle` pauses starts. In `due` and `updating` it also makes the workers refuse a slot for a new turn and hold back a merge, so nothing can begin between the last look and the stop. A run that was granted its slot before asks for its turn again until the update is over or waits again. A refusal before the stop saves the end of the command's error output. An already included commit counts as success.
Before the stop of a `once-idle` update the command saves `due` again and asks the API, which returns it to `waiting` if it finds an agent, a granted slot or a merge that was sent. A merge that is held back doesn't count, although its last answer names pending checks. The command then ends without a stop.

The command requests the stop over IPC so an owner's signal always interrupts the update.
The launcher releases its record and start lock and waits for the command. The command tries a full start with the usual rollback rules, then stops the successful start and waits for it to end.
A trial API can report success before a worker fails. On rollback the command saves the reason again before handing back.
On exit zero without interruption the launcher replaces itself with the same start command. Each start checks the saved target against the running version, including after a crash.

Run statechart simulate with these sequences and the indicated installed guard.

```
found startup --guard installed=true --expect updated
found once_idle startup --guard installed=true --expect updated
found now startup --guard installed=true --expect updated
found now began startup --guard installed=true --expect updated
found now began startup found --guard installed=true --expect available
found once_idle idle resumed --guard onceIdle=true --expect waiting
found once_idle once_idle idle once_idle --guard onceIdle=true --expect due
found now once_idle --guard onceIdle=false --expect waiting
found now began once_idle (rejected in updating)
found now began cancel (rejected in updating)
found now began refused --expect failed
found now began startup rolled_back --guard installed=true --expect failed
found once_idle idle began included --expect updated
found once_idle idle began prepared resumed --guard onceIdle=true --expect waiting
found startup --guard installed=false --expect available
found once_idle startup --guard installed=false --expect waiting
found now startup --guard installed=false --expect due
found now began startup --guard installed=false --expect failed
found now began startup found --guard installed=false --expect available
found found once_idle found now found now cancel once_idle cancel now --guard installed=false --expect due
found once_idle idle --guard installed=false --expect due
now (rejected in current)
```

```mermaid
stateDiagram-v2
  [*] --> current
  current --> available: found
  updated --> available: found
  failed --> available: found
  available --> available: found
  available --> due: now
  available --> waiting: once_idle
  waiting --> waiting: found
  waiting --> waiting: once_idle
  waiting --> due: now
  waiting --> available: cancel
  waiting --> due: idle
  due --> due: found
  due --> due: now
  due --> due: once_idle [onceIdle]
  due --> waiting: once_idle [choice is now]
  due --> available: cancel
  due --> waiting: resumed [onceIdle]
  due --> updating: began
  available --> updated: startup [installed]
  available --> available: startup
  waiting --> updated: startup [installed]
  waiting --> waiting: startup
  due --> updated: startup [installed]
  due --> due: startup
  updating --> updated: startup [installed]
  updating --> failed: startup
  updating --> failed: rolled_back
  updated --> failed: rolled_back
  failed --> failed: rolled_back
  available --> failed: rolled_back
  updating --> failed: refused
  updating --> updated: included
  updating --> due: prepared
```
