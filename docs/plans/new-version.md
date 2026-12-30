# Choosing when to change the factory version

| Trigger        | Owner flow                                                                | Data flow                                                                                                                         |
| -------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| New main       | 1. See version and titles. 2. Choose when.                                | 1. API checks push suites. 2. Save newer green head even during a wait. A failed look adds a warning and leaves the target alone. |
| Now            | 1. Choose now. 2. Follow the manual command in waiting.                   | 1. Verify channel and installation ownership. 2. Save due without a pause.                                                        |
| Once idle      | 1. See remaining tickets. 2. Follow the command when ready.               | 1. Save pause. 2. Read after in-flight starts under each project lock. A ticket resumed before the manual update counts again.    |
| Change of mind | 1. Cancel or choose now. 2. See starts resume.                            | 1. Replace the choice atomically. 2. API and workers admit according to the original project policy.                              |
| Restart        | 1. Return to the same wait or see the result. 2. Choose again on failure. | 1. Compare target ancestry before starts. 2. Clear the choice on success or rollback. An unreadable choice loads as failed.       |

The transition tests cover decisions and recovery. The API tests exercise authorization and real private files with stand-ins for Git and GitHub.
Terminal tests check the commands and tool boundary. Only database isolation tests can establish lock behavior.
Every missing table entry is a rejection. Startup is sent only with a target, idle only while waiting and began only by a future command.
Repeating `once-idle` keeps the wait or the due notice. Switching from `now` to `once-idle` pauses starts and checks the tickets again.
If the ticket list cannot be read, a `once-idle` update returns from `due` to `waiting`.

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
```
