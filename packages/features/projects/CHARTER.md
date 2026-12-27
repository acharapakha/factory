---
kind: feature
name: projects
purpose: Validate project setup input, report settings requiring owner proof, and set up a project.
owner: core
imports: []
entries: ["./api"]
tables:
  owns: [project_setups]
external:
  - name: yaml
    verdict: direct
    reason: Strict YAML parsing with source locations
api:
  imports: [contracts, kernel, domain-settings, platform-db]
---

# Projects

Check project files and set up projects from them.

## Boundary

The caller supplies host and pack defaults and verifies owner proof before applying changes. No files are opened here: the app passes the steps that reach Temporal, folders, the repository host and the installed programs. The app chooses the implementation of the work-source port.

## Interface

`parseProjectFile(text, defaults)` accepts one YAML mapping with projectId, provider (claude), profileId, model, effort, workType, allowedTeamIds, configuration (ProjectConfiguration with at least one repository) and optional profiles (additional claude or codex model profiles with model, effort and modelClass), settings (project patch), approvalCode (true or false), criticalPaths (a list of patterns) and passthrough (true or false, `true` only beside `approvalCode: false`). `approvalCode`, `criticalPaths` and `passthrough` aren't part of the result: each start of the factory reads them (`criticalPaths` with the same parsers, `src/project-yaml.ts` and `src/switches.ts`), so they can change while the project is active. The primary Claude profile and `profiles` normalize into `user.model_profiles.{id}` (`src/profiles.ts`), preserving the owner's other profiles. A legacy review project with no binding choices derives `<profileId>-review` for `validator`, using a digest of long IDs to stay within 64 characters. Checking active roles and chains is independent of the enabled workers. `values` keeps the host's provider state. The project ID is a UUID in lower case. The configuration ID binds the resolved settings. Success includes normalized `profiles`, `bindings` and ownerProof requirements with source lines. Failure gives a code and line without echoing file values.

`readProjectProfiles` checks the profile and binding fields alone. On failure it returns only a code. `checkProjectBindings` and `setUpProject` refuse explicit profile chains before provisioning until setup can store and reopen them.

`setUpProject(input, host)` sets up a project from a parsed file: identities and grants, Temporal namespace, folders, repository copies, settings snapshot, runtime release, one run slot on this host, then `active`. The order and the names of the steps follow the project lifecycle in the settings domain. A failed step throws `SetupStepFailed` with its name and leaves the project in `provisioning_failed`. The same call repeats it. A repeated call with the same input writes nothing. A failure while the project is active changes nothing about its state. The release, the slot and the settings are checked before the first of them is written, so an active project keeps all its rows when one of them is refused. A setup that loses its lock stops before the next step.

- A setting that needs the owner's proof is refused, apart from the first `project.configuration`. Once a ticket was started, that also holds for a file that leaves out a stricter value stored before: the new settings are compared with the stored ones, too.
- `configuration.connectors` with the port `secret-store` is refused: the agent's container gets no project secrets yet. No other field of the file can give it one, because the contract refuses `auth.allow_token_in_sandbox` in a project's settings.
- After setup, `readProjectSetup` gives the profile ID in `setup.profileId`, and its model and effort in `snapshot.values["user.model_profiles.{id}"]` under that ID.
- `checkWorkType(name, workTypes)` refuses a work type that no pack has, and names those that can run. One that requires outputs from a validator is refused, too, because nothing records them yet. A review that only says what it found can run.
- Every skill, and every tool outside `SERVED_TOOLS`, that the packs or the settings name goes on the project's hard-deny list.
- An entry of `policy.hard_deny` or `policy.protected_paths` that is stored stays, even if a retry's file no longer names it. A tool that is served later stays denied to projects set up before.
- A revoked release is refused. Open items keep their release: `setUpProject` then writes nothing and answers with the changes of the parts that differ. A Claude program that tells no version is refused, but counts as such a change while items are open. It answers `undefined` when the project has what is installed.
- `host.checkTracker()` is asked in the step `ticket_tracker`, only while the project isn't active yet, because it can cost a call of the model.
- `serviceIdentities(instanceId)` names the worker and the `gateway`, the server of the run's tools. Each gets member access to the project, the lowest right that opens one. They get it in the last step, so a setup that fails adds no access. A repeated setup adds a missing grant. Another instance ID adds that instance's services and closes none.
- The model belongs to the owner's settings, which all projects share. Setup adds the profile there and keeps a copy with the project, because services can't open the owner's settings. That copy holds every profile of the owner, also one that another project added. The first version runs one project.
- A stored machine layer is part of the snapshot made here. Services get no copy of it, so later snapshots on that machine fail. Nothing writes a machine layer yet.
- `repositoryPath(dataRoot, projectId, repoId)` names the bare copy of a repository.
- Owner settings that change after setup don't reach the project in the first version: its services read the copy made by the last setup that finished.
- A changed file takes an active project back into provisioning, so it never looks active with settings it doesn't have. While a ticket is open it is refused before anything is written. Once a ticket was started, the whole `configuration` and the profile ID are fixed. The copy of a repository that a ticket may have used is never replaced. Archiving or deleting a project is not supported.

## State

`project_setups` holds one row per project. The settings and release tables belong to other features and are written through the database's own functions.
