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

`parseProjectFile(text, defaults)` accepts one YAML mapping with projectId, provider (claude), profileId, workType, allowedTeamIds, configuration (ProjectConfiguration with at least one repository) and optional settings (project patch). The configuration ID binds the resolved settings. Success includes ownerProof requirements with source lines. Failure gives a code and line without echoing file values.

`setUpProject(input, host)` sets up a project from a parsed file: identities and grants, Temporal namespace, folders, repository copies, settings snapshot, runtime release, one run slot on this host, then `active`. The order and the names of the steps follow the project lifecycle in the settings domain. A failed step throws `SetupStepFailed` with its name and leaves the project in `provisioning_failed`. The same call repeats it. A repeated call with the same input writes nothing. A failure while the project is active changes nothing about its state.

- A setting that needs the owner's proof is refused, apart from the first `project.configuration`.
- Every skill, and every tool outside `SERVED_TOOLS`, that the packs name goes on the project's hard-deny list.
- `serviceIdentities(instanceId)` names the worker and the `gateway`, the server of the run's tools. Each gets member access to the project, the lowest right that opens one. A repeated setup adds a missing grant. Another instance ID adds that instance's services and closes none.
- The model belongs to the owner's settings, which all projects share. Setup adds the profile there and keeps a copy with the project, because services can't open the owner's settings.
- `repositoryPath(dataRoot, projectId, repoId)` names the bare copy of a repository.
- A changed file for an active project, and archiving or deleting a project, are not supported.

## State

`project_setups` holds one row per project. The settings and release tables belong to other features and are written through the database's own functions.
