# Choosing a project environment

1. The owner adds or lists a project and sees the setting, or a command to accept a discovered file.
   1. The API reads the private project file for the visible project and scans a configured value before showing it.
   2. Only an absent setting leads to a search of the local target branch. A match is a proposal. Neither outcome writes anything.
2. The owner sets or removes the whole setting and waits for the project to restart.
   1. The change operation checks the input with the project parser. Invalid input returns its sentence without a request.
   2. The existing change queue edits and checks the YAML, then restarts the project or reports the refusal.
3. The owner gets no proposal when the file, scan or repository is unavailable.
   1. The API withholds private values and leaves the rest of the list readable.

Only the read has a new flow. Replay with `statechart simulate environment.machine.json` and
`configured`, `absent found`, `absent missing`, `fail` or `absent fail`.
Every other event is out of order. In particular `found` in `reading` must fail.

The HTTP list test covers disclosure and discovery with a stand-in for Git.
The CLI test checks the proposed command and payload against the SDK, without a launcher.
The file edit test checks parsing and comment retention without starting a project.

```mermaid
stateDiagram-v2
  [*] --> reading
  reading --> configured: configured
  reading --> searching: absent
  reading --> unavailable: fail
  searching --> proposed: found
  searching --> unset: missing
  searching --> unavailable: fail
  configured --> [*]
  unset --> [*]
  proposed --> [*]
  unavailable --> [*]
```
