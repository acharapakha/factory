---
kind: feature
name: projects
purpose: Validate project setup input, report settings requiring owner proof, and set up a project.
owner: core
imports: []
entries: ["./api", "./activities/host"]
host_activities: { imports: [contracts, kernel] }
tables:
  owns: [project_setups, project_changes, question_holds, project_deny_sources, place_choices, place_holds]
external:
  - name: yaml
    verdict: direct
    reason: Strict YAML parsing with source locations
api:
  imports:
    [contracts, kernel, domain-policy, domain-settings, domain-work, platform-db, ports/step-up, ports/worker-runtime]
---

# Projects

Check project files and set up projects from them.

## Boundary

The caller supplies host and pack defaults. The feature binds the owner's proof to the proposed change. No files are opened here: the app passes the steps that reach Temporal, folders, the repository host and the installed programs. The app chooses the implementation of the work-source port.

## Interface

`parseProjectFile(text, defaults)` accepts one YAML mapping with projectId, provider (any ID; the app refuses one that it has no connector for), profileId, model, effort, workType, allowedTeamIds, configuration (ProjectConfiguration with at least one repository) and optional settings (project patch), approvalCode (false unless explicitly true), criticalPaths (a list of patterns), passthrough (true or false, `true` only beside `approvalCode: false`), reviewApproval (true or false, on by default exactly when `approvalCode: false`, refused when enabled with a code) and helpers (true or false).
The last five aren't part of the result: each start of the factory reads them (`criticalPaths` with the same parsers, `src/project-yaml.ts` and `src/switches.ts`), so they can change while the project is active.
The project ID is a UUID in lower case.
The configuration ID binds the resolved settings.
Success includes ownerProof requirements with source lines.
Failure gives a code and line without echoing file values.

The optional `environment` launch switch selects a container image source, tools described in the owner's words, extra instructions and project commands.
With `run: machine` there is no container: it takes only commands and `readable`.
A change of the file through the factory doesn't move a project there or away: only the owner's `switchPlace` below moves its new tickets.
A change with only `tools` keeps the source, manual instructions and commands and replaces any generated setup.
Approval writes the proposal into `instructions` only if its header still matches the description and build inputs.
After approval the first digest in the header identifies the description, so the owner can edit the following lines.
The runner imports the validator and `setupProposal` through `./activities/host`, which imports no project provisioning or storage code.
The runner supplies the model question, scans, build and private proposal storage for [sandbox setup](setup.md).
The switch stays out of stored setup.
Only `run: machine` is stored with it.
Admission gives a project one open ticket at a time while its new tickets work on this computer, by the owner's last choice or else by this stored value.
That is a default for calm, not a safety rule.
Two tickets at once could find a fixed port in use, and as far as the code shows damage nothing.
The repair of a failed main branch is the exception and opens beside the ticket.

Both parsers treat an absent `internet` as `listed` and validate `allowedHosts` against the runner's hostname grammar in that mode.
With `internet: open` they ignore the list.
`parseProjectFileWithLaunch(source, defaults)` returns the same setup result alongside the launch switches and accepts a pre-parsed YAML document.
The caller decides whether to supply the legacy host list when a listed project omits it.
`sandboxNetworkOfDocument` validates a parsed YAML document's `internet`, `allowedHosts` and `npmRegistry` policy for both new sandboxes and `summarizeProjectText`, which parses project text once to read that policy alongside ticket settings and the environment summary.
Both parsers validate the optional `npmRegistry` grant for container environments and keep it out of stored setup.

The parsers accept `merge: direct`, `merge: queue` and files that omit `merge`.
They refuse `merge: external` with a fixed message.

The optional launch switch `trackerStatusTeamIds` lists distinct IDs from `allowedTeamIds`. Omitting it or supplying an empty list disables status changes. Otherwise the launcher gets those teams together with the project's work-source connector ID. This permission stays out of stored setup.

`newProjectFile({ projectId, codeHost, tracker }, defaults)` writes the file of a first project with `internet: open`, without provider, model or roles, and validates it.
`connections(codeHost, tracker)` gives only the lines about the two connectors.

`draftProjectFile` takes the first project's parsed file and stored settings, checks the setup digest and validates the new file.
It keeps the work type, approval rule and effective hard denies, carrying over a `skill:` or `tool:` denial only when the source file names it.
It copies profiles and role bindings unless the request supplies provider IDs for automatic models.
A file using automatic models can specify a list of distinct provider IDs.
Setup and the launcher select all role profiles only from those providers, and the IDs count toward the file digest.
Setup for the new project adds denials for skills and tools that the factory does not serve at that time.
The draft reports when it leaves out a stored denial of agent questions.
When the file exactly matches the generated Codex reviewer, the draft omits that profile and both roles.
Paths beginning with `**/` and protections held only in storage carry over.
It lists the other file patterns it skipped.
The new project copies the effective `approvalCode` and `reviewApproval` values.
It writes `internet: open` unless the owner supplies `allowedHosts` for this addition, in which case it writes `internet: listed` with that exact list.
Passthrough is off.

`changeProjectFile(text, change, taken, defaults)` edits the teams, model, effort and work type in a file and keeps its comments. If no value is new, the text stays as it is. If a profile name is `taken` by another project, a new model or effort gets profiles named `p-<first eight characters of the project ID>` and `…-review`, and the roles are bound to them. If that name is taken too, a number follows it. A removed team also leaves `trackerStatusTeamIds`. `custom_profiles` refuses all but new teams where the roles use several models or another provider than the project. A model or effort change keeps the automatic Codex reviewer and binds `lead` to a Claude profile of this project’s own if another project shares the primary name. Choosing `ticket_without_validation` removes the automatic reviewer and keeps any separate Claude profile and its role. The result is parsed again, and everything else must be equal.

A file may leave out `provider`, `profileId`, `model` and `effort`, all four, if it has no `profiles` and no role bindings. Its models then come only from `withModels`, and the parsed project has no profile, no role and no `model`. Its setup and main pool are stored under the fixed names `any` and `main`. A change of its model or effort is refused with `custom_profiles`, and a draft leaves the lines out, too.

`modelProfiles` turns the models found on a machine into profiles: one of each provider that has a fitting one for writing, review and research, never one beyond the plan. `withModels` puts them into every role of a parsed project. Setup then stores those profiles and roles, while its digest still covers only what the file says. `choosesModels` tells whether the owner chose extra profiles or roles in the file, which the launcher leaves alone.

A `modelPool` written by the project change command stores the selected provider, model and effort as profiles for the kinds of work they can do.
Setup builds role chains from that pool and checks usable profiles for writing, review, research and the selected work type.
This pool takes precedence over the earlier model settings, which remain in the file and apply again when the selection is cleared.
A draft for another project starts with its own automatic pool.

The optional `profiles` map gives additional profiles by ID, of any provider. Pass the shipped roles and work types in the pack defaults to check model classes and bindings. Each explicit role chain lists one or more distinct profiles. Each ticket draws the order of their providers. For explicit choices the validator can use a generated copy of the primary settings with class `review` and ID `<profileId>-review`, using a digest for long IDs. The result includes the primary profile's owner layer revision (`profileRevision`).

Setup stores explicit bindings in the project layer and configured profiles in the owner layer. Both count towards the setup digest. When a file lists extra profiles without selecting one, only the parsed values include generated bindings. An open ticket keeps the earlier setup that stored those bindings. Setup and the worker enable Codex and Antigravity in machine defaults only when a role selects them. Files without any of these keep the original settings patch, digest, release and main pool, even with empty chains. For those files the generated bindings and review profile appear only in the parsed values.

`setUpProject(input, host)` sets up a project from a parsed file: identities and grants, Temporal namespace, folders, repository copies, settings snapshot, runtime release, one pool per stored profile on this host, then `active`. In ordinary setup the order and the names of the steps follow the project lifecycle in the settings domain. After the claim, a failed step on a provisioning project throws `SetupStepFailed` with its name and leaves the project in `provisioning_failed`. The same call repeats it. A repeated call with the same input writes nothing. The release, the pools and the settings are checked before the first of them is written, so an active project keeps all its rows when one of them is refused. A setup that loses its lock stops before the next step.

- A setting that needs the owner's proof is refused, apart from the first `project.configuration`. Once a ticket was started, that also holds for a file that leaves out a stricter value stored before: the new settings are compared with the stored ones, too.
- `configuration.connectors` with the port `secret-store` is refused: the agent's container gets no project secrets yet. No other field of the file can give it one, because the contract refuses `auth.allow_token_in_sandbox` in a project's settings.
- The release pins each readable profile. Identical configurations share one adapter component. Pool IDs stay fixed across edits to the model or effort. A profile name keeps its provider. Profiles of the same provider share one account reference.
- Setup gives each profile pool the same number of agent places. The launcher can supply `input.places`. Otherwise setup keeps the size of the `main` pool or uses two for a new project. Open tickets keep the installed pools unchanged.
- After setup, `readProjectSetup` gives the profile ID in `setup.profileId`, and its model and effort in `snapshot.values["user.model_profiles.{id}"]` under that ID.
- `checkWorkType(name, workTypes)` accepts a work type that `kindOfWork` of `domain-work` calls a change.
  Reports and the built-in `research` kind are ticket-only.
  It refuses unknown kinds and kinds that can't run, with the reason.
  Each refusal names those that a project can have.
- `helpers: true` in the file switches helpers on, without a proof: the owner chose that their own line is enough. Each start reads it, and it isn't a setting, so a chat, a service or the API can't set it. A draft for another project leaves it out. `servedTools` adds `delegate` for such a project, so its release differs.
- The release lists every skill in `input.skills`, the ones that come with the factory, with its digest. A run gets those that the packs or the settings name.
- Every other skill, and every tool outside `SERVED_TOOLS`, that the packs or the settings name goes on the project's hard-deny list.
- An entry of `policy.hard_deny` or `policy.protected_paths` that is stored stays, even if a retry's file no longer names it.
  There is one exception: setup takes back the denial of a skill that now comes with the factory, without a proof, if `project_deny_sources` says that a setup added it and that no file of the project ever named it.
  A tool that is served later stays denied to projects set up before.
  Only the owner can remove it with `allowQuestions`, for `tool:pipeline_ask` and for the skills in the active release, with one confirmation for all of them.
  The file, the current user layer and the pack can each forbid this.
  A skill needs a project without open tickets, because their release may not have it.
- A revoked release is refused.
  Open items keep their release: `setUpProject` then writes nothing and answers with the changes to pinned CLI programs, the sandbox image and session settings for the same adapter version.
  If a program cannot confirm one profile, the comparison uses the stored pins for that provider and reports the program as unreadable.
  With no open items, a changing program or an unreadable profile used by a role fails the release step with a `ProgramFailure` as its cause.
  Setup leaves unreadable unused profiles out of the release, reports each through `host.skippedProfile` and keeps their settings and pools.
  Setup answers `undefined` when the project has what is installed.
- `host.checkTracker()` is asked in the step `ticket_tracker`, while the project isn't active yet, because it can cost a call of the model.
- `serviceIdentities(instanceId)` names the worker and the `gateway`, the server of the run's tools. Each gets member access to the project, the lowest right that opens one. They get it in the last step, so a setup that fails adds no access. A repeated setup adds a missing grant. Another instance ID adds that instance's services and closes none.
- The model belongs to the owner's settings, which all projects share. Setup adds the profile there and keeps a copy with the project, because services can't open the owner's settings. That copy holds every profile of the owner, also one that another project added. The first version runs one project.
- A stored machine layer is part of the snapshot made here. Services get no copy of it, so later snapshots on that machine fail. Nothing writes a machine layer yet.
- `repositoryPath(dataRoot, projectId, repoId)` names the bare copy of a repository.
- Owner settings that change after setup don't reach the project in the first version: its services read the copy made by the last setup that finished.
- A changed file takes an active project back into provisioning, so it never looks active with settings it doesn't have. While a ticket is open it is refused before anything is written. Once a ticket was started, the whole `configuration` and the profile ID are fixed. The copy of a repository that a ticket may have used is never replaced. An archived UUID cannot be used again.

`confirmProjectChange(change, host)` checks both owner scopes for a protected path addition, the removal of denials of agent questions and shipped skills, permanent archive or the place of new tickets.
It builds the terminal preview and challenge from the same subject, including the project, command, login, setup and pinned revisions.
The owner confirms with `yes` when the host reads `approvalCode` as false from the project file, otherwise with a six-digit authenticator code.
For the place of new tickets, the host's `review` may answer words that an earlier call showed.
`offerProjectChange(change, host)` issues the challenge when those words are shown, and the confirmation uses up that same one within five minutes, for the same login and command.
`projectChangeOffered(change, host)` tells whether it still waits for an answer.
The caller must pass the verified state and the project's choice to `checkedProjectChange` with freshly read inputs and database time under the project lock.
Only the returned subject may be applied.

`switchPlace(repositories, directory, owner, wish, prove, read, computer)` is the only way to move a project's new tickets between the sandbox (`sandbox`) and this computer (`machine`), or to other folders and commands on it.
The `wish` is `{ projectId, commandId, place, readable?, commands? }`.
Folders and commands that it leaves out are those of the owner's file, which `read` returns.
`computer` gives the platform and, in `openPort`, a port of the factory from 49152 up that a test run could reach.
Its `exists` tells whether a named file or folder is there.
It refuses with a `PlaceRefusal`, whose `sentence` is for the owner: off macOS, with an open port, for a missing folder, for a file with `npmRegistry`, for folders or commands that the file's own rules refuse, and when new tickets already work that way.
It also refuses a project that isn't active.
`reviewPlace(repositories, owner, wish, read, computer)` makes the same checks and gives only the words to confirm with their digest and the change, or the receipt of a command that was carried out.
The preview says in plain words what agents can do on this computer, quotes the folders and the commands, and counts the owner's choices of a place.
The subject binds the place, those folders and commands, the login and the pinned setup, so the owner confirms exactly what was shown.
The file is read again after the confirmation, and the operator checks the subject and the number of choices under the project lock.
Open tickets keep the place they began in.
`readPlace(repositories, owner, projectId)` gives the owner of the installation and the project the place of new tickets, the file's place and the owner's last choice with its folders and commands.

`archiveProject` replays the owner’s command before requesting proof. A new archive needs an active or suspended standard project with no outstanding work or live connector binding. It checks the confirmed version and snapshot again under lock and takes the permanent archive transition. Setup and history stay readable.

## State

`project_setups` holds one row per project. The settings and release tables belong to other features and are written through the database's own functions.

`project_changes` records one use of an owner challenge per project and links it to the command receipt.
Only the operator writes it.
A protected path addition or permission to ask links the old and new project layer revisions and their settings snapshots.
An archive records the old and new project versions.
Services can read the project's history without the challenge ID or subject digest.
A choice of a place is a row `run_on_machine` or `run_in_sandbox` whose revisions count the choices.
`place_choices` keeps what each choice said, with its folders and commands.
The last one holds over the file, also after a restart.
`place_holds` keeps for each open ticket the choice it began under, where zero is the time before the first one.
Services only read both tables.

Setup appends the file's deny entries and its own additions to `project_deny_sources`. The command records open tickets in `question_holds` with the previous layer revision. These tickets keep running without the tool.
