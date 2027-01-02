# Start the factory on your machine

## Start an installed release

With the Homebrew installation on your PATH, start Docker with Compose and use an existing login in `gh` and `codex`. Run `factory up` from any folder. Homebrew supplies Node, and the release includes the factory's Node dependencies.

On the first start, the factory selects the repository and ticket source when there is only one of each. With Markdown and an empty ticket folder, it then asks in the terminal what the first ticket should do, saves your answer as `TASK-1` and starts it. Press Enter to skip. Save further tickets under `~/.factory/data/tickets/TASK` as numbered files with a heading, such as `2.md`. Tickets start once the API has confirmed the runner's program checks.

Press Ctrl-C to stop. To update an installed release, run `brew upgrade factory`, then `factory up` again. A compatible release continues open tickets with the same project, progress, automatic-start choice and open-ticket limit. Keep the same factory home and Docker volumes. The project file, scanner downloads and work data live under `~/.factory` by default. To use the optional board, run `factory board install`.

## Start from a development checkout

`pnpm factory:up` starts everything and keeps it running until you press Ctrl-C: the local stack, the database migration, the project's setup, the API, the proxy, the worker and the runner. If something is missing, it starts nothing, lists everything at once and says how to fix it.

Sign in to your programs, then run it. That is all: the first start finds your repository and your tickets and writes the project file for you.

With a symbolic link named `factory` on your `PATH` pointing to `deploy/local/installed.ts`, you can run `factory up` from your project's folder and use the same `factory` command for ticket work, such as `factory status`. Run `factory help` to see the local launcher and ticket commands. For a shared name such as `resume`, put `--project <id>` first to reach the ticket command.

To keep this factory elsewhere, export `FACTORY_HOME` with an absolute path in every terminal that starts or uses it, for example `export FACTORY_HOME="$HOME/trial"`.
Leave `HOME` alone so Codex and `gh` can find their logins.
In the instructions and commands below, replace `~/.factory` and `$HOME/.factory` with `$FACTORY_HOME` when you set it.

`pnpm stack:*` commands inherit your whole shell environment. If `deploy/local/.env` uses exported variables to name the Compose project, use the same values for every command, especially `pnpm stack:reset`. The launcher resolves the project name before filtering the environment for `up` and `resume`.

Shell settings from `deploy/local/.env.example` still override the stack defaults. If `.env` references a shell variable as in `POSTGRES_PORT=${DB_PORT}`, define `DB_PORT` in `.env` or export `POSTGRES_PORT` directly. Put extra variables for a custom Compose overlay in `deploy/local/.env`. To keep stack passwords out of the launcher's environment, set them in that file and leave them unset in your shell.

For board downloads, the launcher keeps `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` and their lowercase forms, plus `NODE_USE_ENV_PROXY`, `NODE_EXTRA_CA_CERTS` and `NODE_USE_SYSTEM_CA`. The worker and runner receive none of these variables.

On a Mac each project gets a loopback proxy of its own, because you can move it out of the sandbox while the factory runs.
With a factory port from 49152 up, and on another system, only a project with `run: machine` gets one.
The launcher checks that proxy before writing the system-assigned port to `~/.factory/runner/proxy-<project-id>.port`.
Only that project's runner receives the path in `FACTORY_PROXY_PORT_FILE`.

## 1. Sign in

You need Node 26, pnpm, Docker with Compose (on a Mac: OrbStack), `gh`, and at least one program that does the work: Claude Code, Codex or Antigravity. Tickets come from Linear, if Claude Code has a plugin that brings Linear's server, or from a folder of Markdown files.

```sh
pnpm install
pnpm factory:up
```

On the first start it makes the private folders in `~/.factory`, lists what is still missing, and sets up the first project:

- **Code:** the repository of the folder that you start it from, if you can push to it. Otherwise you choose from the repositories that you can push to. The factory's own folder doesn't count.
- **Tickets:** your Linear team, or the folder `~/.factory/data/tickets/TASK`. Once the factory runs for the first time, it asks in the terminal for the first ticket if the folder is empty. Save each other ticket there as a Markdown file with a heading and a number as its name, such as `2.md`.
- **Questions:** only if there is a choice, by name. Without a terminal nothing is asked: the start ends with one line of JSON that holds `missing` and `choose`.
- **Starts:** ready tickets start by themselves, one at a time. If your tracker already has tickets marked as to do, it asks first.

The first start writes `internet: open`. The sandbox can reach any public internet address, so code can be sent out. A project file that is there is never changed. To change it later, edit `~/.factory/project.yaml`.

At each start the launcher gives the API a private folder with just the application database password and the runner key. It points the API separately to the current authenticator file, device login records and any known account addresses. Project setup still gets the database password for creating projects. Programs running as the same macOS user can still read each other's files, including that password.

To see what can be connected, whether each is ready and how to sign in, run `node deploy/local/factory.ts connector list`. It works before the first start. With `--json` it gives the same for a program.

## The project file

You only need this to change something or to write the file yourself.

```sh
cp deploy/local/project.example.yaml ~/.factory/project.yaml
chmod 600 ~/.factory/project.yaml
```

An existing `project.yaml` that others can read still works as the only project file. Startup warns you and gives the command to make it private.

Open the copy and replace every value in angle brackets. The comments say what each one is. Linear's teams and organization are named by their IDs, not by their short keys. Linear doesn't show the organization's ID. Write `linear:agent:unknown:unknown`: the first start then stops at step `ticket_tracker` and names the right value. Put it into the file and start again. The file holds no password. The first start asks Linear whether the organization and the teams are right.

The file names no model: see "Which models do the work". If you use Codex, put `codex` in `PATH` or set `FACTORY_CODEX_PROGRAM` to its absolute path. For an Antigravity profile (`provider: agy`) it is `agy` or `FACTORY_AGY_PROGRAM`. Setup and the runner use the same path. If setup cannot read a program for an unused profile, it skips that profile and warns you. Open tickets keep their original pins.

An Antigravity profile takes only a model whose name begins with `gemini-`. It needs version 1.6.1 or later: with an older one, two programs that renew the login at the same moment could sign you out everywhere. Stop the factory before you log in to Antigravity with another account, or a running turn can bring the old one back. Antigravity runs your own hooks and tool servers in every session, and no setting stops that. So the factory starts it only when `~/.gemini/config` has none.

You can always change the lines `approvalCode`, `criticalPaths`, `reviewApproval` and `passthrough`, and the rest of the file while no ticket is open. Once a first ticket was started, `configuration` and `profileId` stay as they are, and no setting that protects can be taken out or made looser. Each change counts from the next start.

### Which models do the work

At each full start the factory asks every installed and signed-in program (Claude, Codex, Antigravity) which models it offers. Each provider gives its best fitting model for writing, for reviews and for research. A provider without a model of its own for one of these is only used for it when no other provider has one. A model that would cost extra beyond your plan is never used. All providers are equal: the one with the most of its plan left for the time until its reset writes, and another one reviews. So one with little left for a long time is saved: it also comes after a provider that hasn't told what it has left. If none tells, or two are level, the ticket draws. A correction stays with its writer. `status` says in one line why the writer was chosen and what each provider had left. With one provider, that one does both.

The start says which models it found and keeps them in `~/.factory/models.json`. A ticket that is open keeps the models it started with. If no program answers, the projects keep the models they had. A project without a model from any start can't be set up then: sign in to one of the programs and start again. An older project file may still have the lines `provider`, `profileId`, `model` and `effort`. Leave them there: they are part of what was set up, and count only until a program has answered once.

To choose for yourself, write all four lines `provider`, `profileId`, `model` and `effort`, name the roles under `project.bindings.{role}` in the project file, for example `lead: { chain: [main] }`, and further models under `profiles`. The factory then uses exactly those.

### More than one project

Keep `project.yaml` or put all the files in `~/.factory/projects/`. Give that folder mode 0700 and each YAML file mode 0600. For example, to add a project named `docs`, copy the example to `~/.factory/projects/docs.yaml` and fill it in. Give each project its own UUID, GitHub repository and Linear teams. A shared profile ID must name the same provider, model, effort and model class. Use the same `approvalCode` setting for all projects that run together. At most one of them may have `passthrough: true`.

Startup prints the names and UUIDs. Use `--project <UUID>` in the terminal. The board shows the first project set up successfully, starting with `project.yaml` and then taking files in filename order. A ticket can start only once its worker and runner are both ready. If all projects are archived, only the API starts.

With the owner's login, use `project list` to find a name or UUID, then `project stop <name>` or `project start <name>`. An open ticket prevents a stop. A stopped project stays readable and paused across restarts. A command for one of its earlier tickets, such as a cancel, is kept and delivered once the project runs again. Until then a backup is refused and names the project. Starting it again uses the same worker and runner checks as a new project. Check `project list` for readiness. Edits to `internet` or `allowedHosts` take effect without restarting the factory, including for a stopped project. If you edit other project settings, restart the factory before using `project start`. After a recovery-only start, run a full `pnpm factory:up` before using these commands.

A project that is asked for through the API needs neither a file nor a restart. The running launcher finds the repository and ticket source, copies the rules of the first served project, and runs setup. Then it writes `~/.factory/projects/<name>.yaml` and starts the worker and the runner. New projects requested by the owner default to `internet: open` even if the first project uses a list.

To limit access to named hosts, repeat `--allowed-host <host>` on `factory project add` or supply `allowedHosts` in the API request. This writes `internet: listed`, even for an empty list. Projects requested through chat and requests stored before this change stay on `internet: listed`. In listed mode, discovery checks the default registry for a root Node package and reports missing hosts before setup. Include any additional registries your repository uses.

The other projects keep running during setup. The launcher never replaces a file and serves at most three projects at once. The project counts as ready once the API has confirmed its runner's checks, within 30 seconds. If it doesn't fit the others any more by the time its setup is done, it stays out with the reason. A request never takes over a project that exists already. If any project has the repository or the team, even one that is archived or lost its file, the request is refused and names it. Only a project whose first setup failed doesn't count, so you can ask again. A project that was set up and then stayed out is yours to serve: the log names its draft in `~/.factory/project-requests`, kept for a week after a refusal. Move it to `~/.factory/projects/<name>.yaml` and start the factory again. If a start or a stop comes between, the next `pnpm factory:up` finishes the request. After `resume`, after 29 days without a new start, or if the checkout changed, start the factory again first. A file of your own still counts from the next start.

Use `project add <owner>/<repository> --team <team>` with a team key or full name. Use `--team "Tracker: Team"` to choose one tracker. For a folder, use its name under the factory's `data/tickets` directory. Add `--provider <id>` once for each installed provider the project may use. Without it, the project uses the default models.

```sh
factory project add octo/docs --team "The folder of tickets: Notes" --provider codex
```

Ready tickets in the new project start automatically, one at a time. The provider selection applies to every role, including review. The factory refuses an unreadable folder or a provider without usable models before setup.

Use `project models <name>` to see the project's pool and what the providers offer. To restrict the pool, run `project change <name> --pool-model <provider/model/effort>` with one flag for each model. `--reset-model-pool` restores the earlier settings, including automatic selection for projects that used it. Submit model pool changes separately from other settings. A saved pool change waits for open tickets to finish and holds new ticket starts. Open tickets keep their original models and approval methods. A later model pool change can replace the waiting choice, including after a factory restart.

The same queue carries changes of a project's tracker teams, model, effort and kind of work. The owner asks with `project change <name>` and `--team` (once for each team), `--model`, `--effort` or `--work-type`. For these other changes the launcher closes the project for new tickets, refuses if one is open, and writes the next version of its file beside the old one. It ends the worker and the runner, runs setup with the new version, and only then puts it in the place of the file and starts them again. The other projects go on meanwhile. The new settings count for the next ticket. A team change must use the project's current tracker and workspace.

- If setup fails, or you edited the file meanwhile, the earlier settings are set up again and the change is refused with the reason. If that doesn't work either, for example because GitHub is away, it is tried again every minute, and the project is down until then.
- While a project goes back, a backup is refused and names it with the reason. To go on without it, stop the factory first: the next full start uses the file that is there. No project can be added either if this is the only one that works, because an added project copies its rules from one that works.
- Don't edit a project's file while a change of that project is going on: an edit in the very moment of the replacement would be lost.
- After a crash the next full start uses the file that is there. If the project was going back and its setup fails in that start too, the log names the file that counts, and the next start tries again. A change that hadn't replaced it yet begins again, or is refused if you edited the file meanwhile.
- If another project uses the same profile name, a changed model or effort gets a profile of this project's own, `p-` and the first eight characters of its ID, with a number if a copy of the project has that name too. One name means the same model everywhere.
- A stopped project is refused, and so are model, effort and kind of work where the roles use several models or another program than Claude. Network hosts, passthrough, the repository and everything else in the file stay yours to edit, for the next start.

## 2. Start

The first start after setup builds the sandbox image and takes a few minutes longer.

```sh
pnpm factory:up
```

With a board, a successful start looks like this:

```text
The factory runs. API: http://127.0.0.1:8090. Stop it with Ctrl-C.
Board: http://factory.localhost:8093. A new browser needs a code. Get one with: pnpm factory:board
```

After Ctrl-C it ends with `The factory is stopped.` Your data stays.

## If you want a code for each approval

You approve a merge with a plain `yes` when you omit `approvalCode` or set it to `false`. Every program that has your login can then approve, too. An independent review can approve as described below.

With a 6-digit code from an authenticator app, on your phone or on this computer, such as Google Authenticator or Apple's Passwords, a stolen login alone can't merge anything. Write `approvalCode: true` into `~/.factory/project.yaml` and set the code up. **Run this yourself, in your own terminal.** Its output is secret: don't let an agent run it or read it.

```sh
FACTORY_LOGIN_ROOT="$HOME/.factory/logins" FACTORY_SECRETS_ROOT="$HOME/.factory/secrets" node apps/api/src/main.ts stepup enroll
```

The screen leads you through it:

1. Scan the QR code with the app. If the app is on this computer or can't scan it, or the window is too small for it, enter the name and the key by hand, as a time-based entry. The name is `Factory` and four characters, so that you can tell an old entry from a new one.
2. Type the 6-digit code that the app shows. Your typing stays hidden. You have three tries. After that, delete the new entry from the app and run the command again, because it makes a new key.

It worked when it prints `Approval code saved.` and your recovery codes. One of them replaces the 6-digit code if you lose the app or the device. Each approves once, but even a used one still allows a new setup, so keep all of them secret. Store them somewhere safe: they are shown once.

If you run it again, it warns you first. To go on, you need the current 6-digit code or one of your recovery codes; if you have neither, delete `~/.factory/secrets/stepup/owner` and run the command again, which then asks for neither. Going on replaces the entry in your authenticator and all recovery codes; Ctrl-C keeps them. Afterwards delete the old entry from your app.

You can change the line whenever you like, also while a ticket is open. Merge approvals follow it from the next start. Project and incident commands read the file each time. With `approvalCode: true`, the factory needs a readable authenticator file to start. It never goes on without the code by itself.

When a plain `yes` is enough, don't open the API's port to other machines, for example with a tunnel. The factory can't see one, and whoever has your login could then approve from there.

## Critical changes

Some changes can't be taken back. The card first says whose decision it is, then `MAKE A CRITICAL CHANGE` and why. Fixed rules decide that: they look for changes to stored data, removed or changed parts of a published contract, a package version to publish, other `scripts` or another `packageManager` in a `package.json`, workflow jobs that can act outside the repository, local actions, private text, and questions that are still open. A change to these rules counts too. No rule judges whether a change is right. An install script in a new `package.json` counts as ordinary code, because the tests of a change can run any code as well: look at it in the review.

Not quite right? `send-back <approval> "<what should be different>"` closes the request for good. The agent goes on from its change with your words, and the next review reads them too. If that review finds them followed and has no other objection, the change goes on like any other. If it finds them not followed, the change goes back to the agent. If no review read them, the change waits for you. To see the next version yourself in any case, add `--show-next`. `reject` ends it. If you start the ticket again, that is a new start, and its returns count from zero. Your words go to the agent and into the factory's storage. The factory puts them into no commit, branch or pull request, and tells the agent not to quote them. The card shows every commit message before you approve. A ticket that was started before this version can't go back.

`approve <approval> --yes <digest> --unless-critical` approves only a change that no rule calls critical, also for a program. This is a promise of the program that asks: whoever has your login can leave the option out.

To add files of your own, write one line into `~/.factory/project.yaml`. It counts from the next start. A change to such a file is then critical. No setting reserves a file for you: a program that may approve can also approve such a change, once it names the rule `project_path`. A card that is already open keeps its reasons. When you add one of its files, a program can't approve that card any more, and you still can. If a program approved it before and the factory has not begun to push, it asks again. Once it has begun, the merge is held until you take the path out again and restart the factory, and `status` says so:

```yaml
criticalPaths: ["infra/**", "src/billing/**"]
```

For a pull request that the factory didn't make, `node scripts/critical-changes.ts <base> <head>` applies the same rules to two commits. Run it from a checkout of the target branch. Exit code 0 means not critical, 1 critical, and 2 unknown.

### Approval by a second agent

With `approvalCode: false`, **a passed review approves the finished change without you**. This is on even without a `reviewApproval` line. It applies only to tickets with a review (`ticket_with_review`). Each project can use it independently of the others and of `passthrough`. A project added through the API copies the first project's choice.

The reviewer must use a different provider from every writer, including helpers and earlier passes, when the project has more than one enabled provider. A provider waiting for quota still counts. With one enabled provider, a fresh agent in its own read-only session can approve unless the project requires a different provider. The approval records why the writer and reviewer shared the provider. Its approval covers the exact commit and diff it read on this pass. It can approve critical changes too, **including changes to the approval rules themselves**. The card's title says `Approved without you by an independent review`. The repository's checks still have to pass.

If the target branch moves after the review, the factory joins it with the change and has the joined commit reviewed again, up to three times per ticket. After that the change waits for another approval.

If the agent can correct everything that the reviewer objects to and the objection holds nothing private, the factory first sends the change back to it. Otherwise a doubt, a failed or missing review, or a review that fails the provider requirement leaves the change waiting for another approval. After such a return only a new passed review of the corrected version lets a review or a program approve it. Only you can decide about private text, an earlier refusal or withdrawal, instructions that no review confirmed, a version you asked to see or an open question.

To turn this off, write `reviewApproval: false` in the project file. Changes count from the next start. After you switch it off, a review approval no longer counts. If nothing was pushed yet, the factory asks again. After the push the merge is held until you switch it on again and restart, and `status` says so. A project that requires a code always has review approval off.

### Let a program approve the rest

With `passthrough: true` in the file of a project an agent of yours can approve merges while you are away, critical ones too. This includes changes to the rules for approvals themselves. It counts for this project alone, also when others run beside it, and only one project may have it. It counts only if you are its owner. It needs `approvalCode: false`, and it counts from the next start. Give the agent a login of its own, never yours:

```sh
FACTORY_LOGIN_ROOT="$HOME/.factory/logins" node apps/api/src/main.ts login create my-agent --via my-agent
```

With this login a program can read the inbox, the card of an approval, its exact change and why it is critical or not. It can take back what it approved itself, and approve:

- a change that no rule calls critical, with `approve <approval> --yes <digest>`;
- a critical change whose reasons are all of the kind `check`, if it names each of their rules: `approve <approval> --yes <digest> --checked stored_data,mode_guard`. The factory's records keep the names. They say what the program claims to have looked at, not how well it did.

It can't decide what the card marks as `owner`: a change you refused or took back, one you sent back whose review didn't confirm your words, one you asked to see again, an open question of the agent, and private text that would be published, also when a reviewer found it. The first line of the card says whose decision it is. A card from before this version stays yours if it is critical. The program can't read your conversation with the agent or a reviewer's full text, only the kinds of objection.

Before shipping, the factory runs `pnpm run check:changed` if the pinned base revision defines it.
Then it runs the `build` and `test` commands of `environment.commands` in the project file, where the project's agents work: in the sandbox or on this Mac.
They must pass there without your logins, or no change of the project is shipped.
They run one after the other in one copy of the finished commit, as in a CI job, so the test finds what the build left.
What they change there is not part of the change that is shipped.
The pull request names each command, the place and the outcome.
If a check exits nonzero, or a `build` or `test` command can't finish, the writer gets a correction turn.
A result that is still red starts another round of the same ticket with the scanned output.
If `check:changed` cannot finish, the pull request records that outcome.
Tickets that were open before you added the commands must pass them too.

Everything else is refused by the service, not only by the program: an unclear change, an incomplete list, a rejection, starting or cancelling work, and reading its state. The card's title and the factory's records name the program, so its approval never looks like one of yours. `status <item>` shows it, too.

When the target branch moved, the factory joins it with the change, and the joined change keeps the results of the agent's commit: the sandbox check ran on the writer's commit. What protects there is the required CI on the joined commit, so switch this on only in a project whose CI must be green before a merge.

- To stop one program at once, run `login revoke my-agent` the same way. What it approved before stands. Take it back with `withdraw`, or end the work with `cancel`.
- To end the mode, write `passthrough: false` and start again. What a program approved and what was not merged yet no longer counts. If the factory has not begun to push, it asks you again. Once it has begun, the merge is held, and `status` says so. Write `passthrough: true` again and restart, or cancel the ticket. If its pull request is open, you can also merge it yourself. A held merge is looked at every hour, after the first day once a day, and at once when you pause and resume the ticket. As long as it is held, no other ticket of the project is merged. If the target branch or the change moves in the meantime, the approval ends and the ticket goes on as it would without the hold.
- `withdraw <approval>` takes an approval back as long as no step under it was sent or may have been. A push whose answer got lost counts as sent. The factory asks again, and then only you can approve. Later, `cancel <item>` ends the work.

A change to a protected file, such as a workflow, no longer ends the work on a ticket: it is named to whoever approves. A link that has such a name or leads to such a file is still refused. If every change must wait for you, set both `passthrough` and `reviewApproval` to `false`.

## An installed release

A release has no Git repository. Its `build.json` names the commit and the digest of every file, and each start checks them. In `node_modules` the start compares only the installed versions and the workspace's links, so it doesn't find an edited file inside a package. Your own files there may be `deploy/local/.env` and `deploy/local/overlay.yaml`.

## When something is missing

Each line under `The factory can't start yet:` is one thing to do. Then run `pnpm factory:up` again.

After a crash, `pnpm factory:up` stops surviving programs recorded by the earlier launcher and removes its leftover proxy container. It reports each cleanup as it goes.

| It says                                                                                   | Do this                                                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `there is no folder …`                                                                    | Check its disk first. Run `pnpm factory:secrets` only if you want an empty folder.   |
| `other users can open …` or `Only you may read …`                                         | Run the `chmod` command in the line.                                                 |
| `Set up your approval code …` or `… must say approvalCode: true or …`                     | See "If you want a code for each approval".                                          |
| `Write the project file …`, `… still has the example's values …` or `… needs the lines …` | Step 1. The line names the places.                                                   |
| `… has invalid profile settings`                                                          | Run the printed `project check` command and correct the line it names.               |
| `Docker does not answer`                                                                  | Start Docker.                                                                        |
| `Docker has no Compose plugin`                                                            | Install Docker Compose.                                                              |
| `Docker must run on this machine …`                                                       | Choose a local engine with `docker context use`.                                     |
| `There is no image sandbox-base:local`                                                    | `images/build.sh sandbox-base`. A normal start does it by itself.                    |
| `There is no image …@sha256:…`                                                            | Run the `docker pull` command in the line. A normal start does it by itself.         |
| `Could not build …` or `Could not pull …`                                                 | The lines below it say why. Often it is the network or a full disk.                  |
| `Docker gives images built here no digest`                                                | Turn on the containerd image store in Docker's settings, then build the image again. |
| `The Claude program is not installed`                                                     | Install Claude Code, run `claude` and enter `/login`.                                |
| `Skipped profile …` or `Codex could not confirm its settings`                             | Check the named program, model and effort. See "The project file".                   |
| `Antigravity runs your …`                                                                 | Remove what the line names from `~/.gemini/config`, or remove the `agy` profile.     |
| `Antigravity before version 1.6.1 …`                                                      | Update Antigravity.                                                                  |
| `GitHub's program gh is not installed`                                                    | Install it and run `gh auth login`.                                                  |
| `No Claude plugin brings Linear`                                                          | Install a plugin with Linear's server in Claude Code and log in to it.               |
| `The secret scanner can't be fetched`                                                     | Check the network, then run the command in the line to see why.                      |
| `Node … is too old`                                                                       | Use Node 26.                                                                         |
| `Unset …`                                                                                 | Remove that variable from your shell. It is for tests.                               |
| `An earlier start still runs …`                                                           | Run the `kill` command in the line.                                                  |
| `The command of an earlier backup still runs …`                                           | Wait until it has ended, or run the `kill` command in the line. It may still write.  |
| `The proxy's container of an earlier start is still there`                                | For `resume` or a backup, run the printed command.                                   |
| `… can't be used. Project file, line …`                                                   | Step 1. Correct that line.                                                           |
| `The factory runs from its Git repository …`                                              | Clone with Git or install a release with its `build.json`.                           |
| `Release file … was added`                                                                | Move that file out of the release's folder.                                          |
| `Release file/folder …`, `The release's node_modules …` or an error about `build.json`    | Install the same release again.                                                      |
| `Another program uses port …`                                                             | Stop that program, or see `FACTORY_PORT` below.                                      |

Other messages before anything starts:

- **`GitHub requires no check …`** or **`GitHub doesn't require a branch to be up to date …`** The factory starts anyway and looks at the checks and the branch before each merge. GitHub alone can still refuse a merge if something changes after that look. In the settings of the repository, add a rule for the target branch that requires its checks and an up-to-date branch.
- **`The target branch requires a merge queue …`** The factory uses the queue for approved changes.
- **`Another start of the factory runs …`** Use the terminal where it runs, or stop it there.
- **`The local stack runs only in part …`** Run `pnpm stack:down`, then start again.
- **`No login can be made in …`** Read the reason in the message. Startup and the update check briefly wait for a busy login store. If the lock remains after every login command has ended, remove the empty `.writer` directory in the login store and try again.
- **`… differs from the local stack's own setting`** The stack's password was changed after the first start. Set it back.

## When it stops by itself

If one program ends, all of them stop, except for the board: see "See the board". The last line names the program and its reason. These are the likely ones:

If a login is refused or a plan runs out during a turn, the runner reports the cause. The ticket goes on with the next profile of the role, or waits, and the program is tried again later.

- **`runner … Claude is not logged in …`** Run `claude`, enter `/login`, and start again.
- **`runner … Claude's service didn't answer …`** Check the network, then start again.
- **`runner … The Claude program was not found, or it doesn't tell its version …`** Run `claude --version`. Install or update Claude if it fails.
- **`runner … usage limit …`** `/usage` in `claude` shows when it ends.
- **`project setup … Setup failed at step …`** The line says what to check: the login of `gh` for `repository_copy`, Linear for `ticket_tracker`, `claude --version` for `runtime_release`.
- **`project setup … A provider account address appears in this repository …`** An agent that reads a listed address in a file or commit ends its ticket. Take the address out of `~/.factory/runner/account` and start again. The factory works without it.
- **`project setup … The project has another run slot …`** You changed `profileId` or `FACTORY_PORT`. Put the earlier value back. If no ticket was started yet, you can also give the file a new `projectId`.
- **`project setup … The project file changed, and ticket … is still open …`** The ticket goes on with the earlier file. Put the earlier values back and start again. Once the ticket has ended or is cancelled, stop the factory, change the file and start it.
- **`project setup … The project file changed configuration.repos …`** `configuration` and `profileId` are fixed once a ticket was started. Put the earlier value back. For another repository or tracker, give the file a new `projectId`.
- **`project setup … The project file loosens …`** A setting that protects, such as `ci.tainted_mode: deny`, can't be taken out or made looser once a ticket was started. Put the earlier value back, or give the file a new `projectId`.
- **`database migration … older than its database …`** You started an earlier version after an update. It changed nothing. Start the newer version again, or restore the copy of the database from before the update.
- **`API … The approval code is required …`** The code's file is damaged. Setting it up again doesn't repair it. Delete `~/.factory/secrets/stepup/owner` and set the code up anew, or write `approvalCode: false`.
- **`API …` or `worker …` about the database** The database stopped. Look at it with `pnpm stack:logs`.
- **`worker … Temporal isn't ready …`** Run `pnpm stack:down`, then start again. Your data stays.

## Choose when to update a checkout

Run `node apps/cli/src/main.ts new-version` for the running commit, the newest green main found with Git and `gh`, and up to five changes.
The factory checks at startup and every five minutes. Installed releases cannot check yet.

Only the installation owner can choose. Leave the factory running in its terminal.

- `new-version now` begins the update with tickets open. The first stop interrupts running agents. Open tickets go on after the restart.
- `new-version once-idle` pauses new starts across projects. The board names up to ten tickets the factory is waiting for. It waits only for agents at work, also those of a paused ticket, and changes being merged. A change whose checks don't start isn't being merged. All other tickets stay open without delaying the update and go on after it, such as one that waits for a person, its next try, a free run slot or its provider's limit. When nothing is left to wait for, the factory prepares the update. From then on no ticket begins an agent's turn or a merge. The factory looks again before it stops. If it still finds work, it lets tickets go on and waits again. After the update it resumes the queue.
- `new-version cancel` withdraws the choice. You can also switch to `now` while waiting. Once the update begins, the choice is fixed.

The choice survives a stop or crash. The factory uses the command below for the chosen commit, tries a full start, then stops that start and restarts in the original terminal. The trial checks that workers and runners start but does not prove that they take up work. The API runs during the trial, so it can still update ticket states in the tracker and publish the tickets of an approved plan. It skips the later report on individual tickets.
Run `new-version` to see the result and the reason for a failure. A refusal leaves the factory running. If the new version fails to start, the same rules for going back apply as below.
The update clears its own pause and choice even when the previous version runs again. A project you closed to new starts stays closed.

## Update the factory

Leave the factory running, with its tickets open. In a second terminal, in the checkout that it runs from, use the same environment as at the start.

```sh
pnpm factory:update
```

To choose an earlier commit on `main`, append its full commit ID. It must include the running version. If the running version already includes it, the command finishes without stopping anything.

1. It fetches `main` and reads with `gh` the checks that ran for the chosen commit (by default the newest) on `main` itself, the `ci` workflow among them. Then it installs that version in a temporary folder, fetches missing images and checks this machine and the database with it. The factory still runs.
2. It stops the factory as Ctrl-C does and waits until it has stopped. If the new version has database migrations, it also stops the local stack, even if you started that yourself, and copies the database into a new Docker volume. The start brings the stack back.
3. It moves the checkout forward, installs and starts the factory again in this terminal. It says how long the factory was down. It names each project whose new tickets stay closed for now.
4. After a bit more than a minute it says for each ticket that was open whether it goes on, and why if it doesn't. A ticket that waits for you to resume it doesn't go on, also if that was so before. One that started during the stop in a project that doesn't run now is named by its item ID. If a project ran before the update and takes no new tickets then, it says that the update is not complete, and the command later ends with exit code 1.

It cancels no ticket, closes no pull request and waits for no ticket. The command stays in the place of `pnpm factory:up`: Ctrl-C stops the factory.

**It refuses, and the factory runs on,** if the checks or one of their results are missing, unfinished or not green, if the new version has database migrations and the installation isn't managed (see below) or another container uses the database volume, if the factory isn't a Git checkout, if the checkout has changes or commits of its own or isn't the one that the factory was started from, if a project is being added or changed, or if another update or backup runs.

New starts are usually closed for less than two minutes, but copying a large database takes longer. The stop is never forced: a write to the tracker that hangs can take up to 150 seconds to end. If the factory hasn't stopped after six minutes, the command says so and ends without changing the version.

If the new version doesn't start, the command says why, goes back to the previous version and starts that with the same tickets and the same database.

If the new version had begun with its database migrations, the previous version can't be trusted with that database. The factory then stays stopped, with the new version in the checkout. The command names the volume with the copy from before the update, `<volume>-before-update-<ID>`. Put the reason right and run `pnpm factory:up`.

The command writes each copy once and never puts it back or removes it, also not after an update that worked. Once you no longer need one, remove it with `docker volume rm`.

For an installed release, install the newer release instead.

## Maintenance on a managed installation

From the installed checkout, after a successful setup and with the launcher and stack stopped, run `node deploy/local/maintenance.ts init` once. Run `pnpm factory:up` to record the new Compose settings. Unmanaged homes keep their existing startup behavior.

The private `maintenance/selection.json` in the factory home selects the data folder and doubles as the Compose override for the external Postgres volume. Keep the whole maintenance folder outside backups of project data. An unfinished switch, a missing register, a different incident generation or an open incident blocks managed starts and copies. Use the launcher for a managed stack. Direct `stack:*` commands do not select the pair or take the start lock.

- Run `node deploy/local/maintenance.ts backup COMMAND [ARG...]` with a clean checkout. If the launcher is running, the helper defers backup during a project addition, checks for work before requesting a temporary stop and checks the project set again after the stop. It takes the start lock, checks again with only Postgres and Temporal running, stops the stack and runs the command under the lock. A busy or unreadable installation skips the command.
- After every attempt, including a failure, run `node deploy/local/factory.ts resume --maintenance`. This starts the original installation only if a temporary restart is pending. If the launcher crashed or could not cancel the restart, check the installation before resuming manually. An ordinary successful resume also clears the request. To leave a temporarily stopped installation off, run `node deploy/local/maintenance.ts stop`.

The `backup` command passes `FACTORY_DATA_ROOT`, `FACTORY_POSTGRES_VOLUME` and `COMPOSE_FILE` to the offline program. Keep it in the foreground and keep its helpers in the same process group. On interruption the launcher waits for the group to stop before releasing the lock. The helper supplies no archive format or verification.

## Stop for a suspected secret

From the installed checkout run `node deploy/local/incident.ts stop PROJECT DETECTION ENTRY...` with lowercase UUIDs. Supply the project, a fresh detection ID and the affected entry IDs. Use `empty` in place of the entries if there are none. **Never supply the value, a log line or a description.** Keep the detection ID for the owner.

The command records the incident outside project data before it waits for the launcher to stop. It needs no login, network service or database. It cancels pending restarts and stops the local Compose stack, including a stack running before the launcher started. If it reports that starts are blocked but cannot verify shutdown, check the remaining programs and Docker. Repeat the stop with the same IDs. Keep the private register in `maintenance/register.json` (or `incident.json` before adopting maintenance).

These commands require the owner’s own `FACTORY_TOKEN`. These commands start only the existing Postgres service for ownership and challenge checks and stop it again. A missing database leaves the installation blocked. Each question expires after five minutes.

- For a false alarm run `node deploy/local/incident.ts false-positive DETECTION`. After the last false alarm is cleared, start manually.
- Otherwise revoke the credential at its issuer. Run `node deploy/local/incident.ts rotation DETECTION TIME REFERENCE` with the UTC time in `YYYY-MM-DDTHH:mm:ss.sssZ` form and a UUID pointing to the evidence. Only the digest of that pair goes into the register.
- Check a single removal target with `node deploy/local/incident.ts confirm DETECTION ENTRY`, or use `empty` for an explicitly empty set. This check changes no entries and grants no reusable approval. A real incident stays blocked pending remediation.

All three confirmations require a terminal and a readable file for every project that hasn’t been archived.
After checking the preview, enter a six-digit code if any of those projects has `approvalCode: true`. Otherwise type `yes`.

## When something changed while a ticket is open

A compatible factory build can continue an open ticket. A ticket keeps its agent CLI, sandbox image and model settings. If setup finds a mismatch in a required dependency, `factory up` names the affected work and keeps the project available for status reads. Work waits with its progress saved. Restore the dependency named in the startup message, then stop the factory and run `factory up` again.

A start with held work also blocks `factory resume`. Use `factory up` to check the dependencies again.

Once no ticket is open, stop the factory and run `factory up` to use the installed dependencies.

## After a crash

After a crash of `pnpm factory:up` itself, the parts it started can live on. The next start names them and how to stop them. It stops nothing by itself.

## Start a ticket

Each start writes the factory's address and a new login for your terminal into `~/.factory/client.json`, which only you can read. The command line reads that file if `FACTORY_API_URL`, `FACTORY_TOKEN` and `FACTORY_TOKEN_FILE` are all unset, so in a second terminal you can run it without any of them. Every program that runs as your user can do the same. The login lasts 30 days, and the next start writes a new one. To end it at once, run `login revoke factory-terminal` with the login root and API program below.

To set the variables yourself, for example for the commands further below that need `FACTORY_TOKEN`, make a login once. The same command renews it after 30 days:

```sh
export FACTORY_API_URL=http://127.0.0.1:8090
export FACTORY_TOKEN="$(FACTORY_TOKEN= FACTORY_LOGIN_ROOT="$HOME/.factory/logins" node apps/api/src/main.ts login create terminal)"
node apps/cli/src/main.ts --project <projectId> start <ticket>
```

Run `node apps/cli/src/main.ts --project <projectId> take-over <item>` to continue a ticket in your own terminal. With the local factory stopped, confirm with `yes`. The command uses the recorded installation and starts only PostgreSQL and Temporal temporarily if the local stack is down. It shows where it copied the saved Git workspace, including uncommitted changes, any available transcripts, and a resume command when the provider supports it.

With the local factory running, the project owner can return work with `factory return-work <item> <absolute-folder> [projectId]`.
Choose the kept Git folder that contains the work to finish.
If the folder and target now share a newer base, use a copy of the change on the takeover base or finish it manually.
The command copies its Git change, including tracked edits and unignored new files, and reports the ID to use with `status`.
Resolve differences between staged and working versions before retrying a refused return.
The factory carries the copy into implementation, review and delivery under the project's usual gates.
The original folder stays available for continued manual work.
If you already merged the change, use `factory return-work <item> --done [projectId]` to record completion.
The factory applies the project's usual tracker write settings.

`status <item>` says what happens now and since when, then what comes next and whether somebody has to act. It also shows the agents' time and tokens. Input counts every call of a turn, so the same conversation counts again each time it is sent, mostly as cached input. What Claude uses to shorten a long conversation is missing. At the end it says whether the ticket was delivered, failed (and why) or cancelled. `diff <approval>` prints the exact change before anything is pushed. `approve <approval>` shows what would be done and asks for your yes, or for your code if you want one. Every merge needs a recorded approval. A script answers with `approve <approval> --yes <digest>`: the digest stands in the last line of the card, and a code can't be given this way. For an agent that answers for you, add `--unless-critical`: see "Critical changes". After the approval the change is shipped: it is merged when the checks are green. Once all checks finish, the factory waits if the same checks failed on the target branch. Otherwise it runs failed GitHub Actions jobs once more on the approved commit. If every failed check passes and the rest are green, the original approval still counts. If the rerun fails or cannot start, the failure goes back to the writer. A corrected commit needs your approval. The whole wait ends after two hours. A merge that is already being sent then can still land up to two minutes later, and `status` says so. `stop <item>` ends what the agent does now, and the item then waits for you. `resume <item>` lets it go on: the agent starts its step again from the beginning, without the files and commits from before the stop. If it had finished the step, its result counts. Resume only while the runner runs, because a step that finds none fails after a minute. `reject <approval> "<reason>"` ends the work without a merge. For another attempt, change the ticket and start it again. Put `node apps/cli/src/main.ts --project <projectId>` before each of these.

### How many tickets and agents work at once

At each full start the launcher checks how much memory and how many processors Docker has. It keeps 2 GiB for the stack, proxy and short helpers, then counts one agent per 2 GiB left and one per processor, because an agent mostly waits for its model. The smaller count wins, up to 14 agents. Each agent takes one of Docker's roughly 30 networks and the stack takes nine, so a few stay free for test stacks. A sandbox can still use up to 4 GiB.

All projects share these places, so one project can use all of them while the others have nothing to do. A project with nothing at work still gets one agent when all places are taken, so for a while there can be one more agent for each other project. There are always at least two places, also if Docker can't report its resources. For example, 14 GiB and 16 processors give six places, and 28 GiB and 16 processors give thirteen. A project added while the factory runs can use two until the next full start.

`admission status` shows the project's limit on open tickets. It defaults to one. Use `admission manual --max-open 5` to start tickets yourself or `admission auto --max-open 5` to let the factory start ready tickets. **A ticket in delivery counts too.** When four agents can work, five open tickets allow four agents and one delivery. Each project delivers one change at a time. Raising the ticket limit cannot give the machine more agents.

An automatic start waits for a free agent. A ticket you start yourself can wait for one. Each agent has its own sandbox and repository copy. Agents of the same provider share its login and plan. An agent waiting for your answer or its plan keeps its place. You can answer, stop or cancel the ticket. Lowering the limit lets existing work finish and limits how many turns can run together. Draining stops new starts and lets existing work continue.

An update keeps the stored mode and ticket limit. If you already use `auto` with a high limit, more agents can start as soon as the project has more places. Lower `--max-open` before updating if you want fewer. With open tickets the project keeps its old number of agents until the next full start without open tickets. A resume uses the installed number.

## Let an agent use the factory

### Ticket tools for a local MCP client

With the local factory and the MCP client installed, use the owner's terminal to connect a named program. Each command creates a private login file and registers a read-only MCP server in the client's user settings.

```sh
factory mcp connect claude desk-reader
factory mcp connect codex codex-reader
```

For another stdio MCP client, run `factory mcp connect config <name>` and copy the printed entry into its MCP settings. Pass `--takeover` when connecting a program that should take over and return work. Use a distinct name for each program. The configuration carries the local installation's home, port and login file path.

Use `factory_projects` to find project IDs, `factory_queue` to see tracker tickets and `factory_status` to list factory work. `factory_ticket` returns the ticket and the latest item's status and review, when present. Tool results put ticket and review text under `untrustedData`.

With a takeover login, call `factory_take_over` with the item ID. If the result is pending or unknown, repeat it with the returned command ID. After editing a local Git checkout, call `factory_return_work` with the same item ID and the checkout's absolute path. Use the same login for both calls. The factory copies the change and queues a continuation through its usual return checks. If the return could not be confirmed, check the old item's status and the latest item for its ticket before retrying.

Logins expire after 30 days. Run `factory mcp connect config <name>` with the original grant to renew the existing file. Use `login revoke <name> --mcp` or `login revoke <name> --mcp-takeover` with the same login root and the owner's token to withdraw a grant.

### Chat tools

Make a separate chat login in the terminal that has your own `FACTORY_TOKEN`. Save it in a file that only you can read or write.

```sh
(
  umask 077
  FACTORY_LOGIN_ROOT="$HOME/.factory/logins" node apps/api/src/main.ts login create chats --chats > "$HOME/.factory/chat-login"
)
```

In the chat's MCP configuration, run `apps/cli/src/mcp.ts` with Node 26 on its path. Set `FACTORY_API_URL` to the server address and `FACTORY_TOKEN_FILE` to the absolute path of the chat login file. The tool checks the login's capabilities before its first factory request outside discovery, and refuses a login that opens no project, so you set up the very first project yourself. The chat can read and start tickets, ask for another project and show what waits for you. You give approvals, send remarks, answer questions, do human steps, cancel work and change settings with your own login.

Run `node apps/cli/src/main.ts guide` from the repository root for the workflow.

## Keep something of your own

Your own instructions, skills, kinds of work, tools and connectors count for the whole factory. Use your own login:

```sh
node apps/cli/src/main.ts own add instruction ~/lead.md --why "Shorter texts"
node apps/cli/src/main.ts own list
node apps/cli/src/main.ts own undo <commit>
```

A connector or tool is `waiting` in the list until you accept it, and again after each change of its files. Accept a connector with `node deploy/local/factory.ts own accept <connector>` and a tool with `node deploy/local/factory.ts own accept tool <name>`. A newly accepted tracker is available while the factory runs. An updated version of a loaded tracker takes effect at the next start.

The chat login can't do this. If an agent should do it for you through MCP, make another login with `login create own-layer` and save it in a file like the chat login. Then set up `apps/cli/src/mcp.ts` a second time with `FACTORY_TOKEN_FILE` naming that file. There, of the tools that ask the factory, only `factory_own_list`, `factory_own_add` and `factory_own_undo` work. The file holds a login with all your rights, so an agent that can read files could also approve with it.

## Add a protected path

Use the owner's terminal login with the database running and no open ticket in this project. Replace the UUID with the one from `project inventory`.

```sh
node deploy/local/factory.ts project settings add "$projectId" policy.protected_paths 'tools/publish/**'
```

Give a relative path, or end it with `/**` for a subtree. The addition is permanent. Check the path, project, revision and command ID in the preview before typing `yes`.
With `approvalCode: true` in this project’s file, enter six digits from your authenticator instead.

Without a terminal, this command, `settings allow-questions` and `project archive` print the change and its digest and stop.
If the project accepts a plain `yes`, review the change and repeat the command with `--yes <digest>` after any `--command-id <id>`.
A different digest stops the command and shows the current change.

While the factory is being started, updated or backed up, `settings add` refuses and changes nothing.

If you lose the answer, repeat the same command with `--command-id <id>` to recover the receipt. A saved change needs no new confirmation. If the change never committed, review it again. Use `settings history` or `settings explain` in place of `settings add` and omit the path to inspect the setting.

## Let agents ask you questions and use new skills

A project that was set up before agents could ask, or before the factory brought a skill along, needs this once. Use the owner's terminal login with the database running. The command names what it takes back. For questions open tickets don't matter: they go on without them, and new ones may ask. For a skill no ticket may be open. A skill that the project file denies stays denied.

```sh
node deploy/local/factory.ts project settings allow-questions "$projectId" "$revision"
```

`settings explain` with `policy.hard_deny` shows this line with the revision filled in if the project needs it. Check the denials in the preview and type `yes`, or enter your six-digit code if the project has `approvalCode: true`.

## Archive a project permanently

Stop the factory and leave PostgreSQL and Temporal running. Finish or cancel a pending maintenance restart first. Use the owner's terminal login and the UUID from `project inventory`.

```sh
node deploy/local/factory.ts project archive "$projectId"
```

Check the UUID and version before typing `yes`, or entering your six-digit code if the project has `approvalCode: true`. If work or a binding blocks archive, the command lists its kind and ID. A stopped project can be archived too. If a command for one of its tickets still waits, start the project first so that it is delivered. In doubt it refuses, because an archive is permanent: a push that was given up and later found on GitHub blocks it until you [answer it](#answer-a-push-that-was-found-late), for example. Some cases can't be settled yet and keep the project from being archived: a pull request or merge that was found late, a write whose outcome stays unknown, a repository that can't be read any more, and a turn of an ended run that the factory does not give back by itself. A ticket status that the factory could not set in Linear and left to you does not block the archive and stays as it is. To recover a lost answer, repeat the command with `--command-id <id>` using the ID printed before the prompt.

The UUID can never be reactivated or reused. You can remove or replace its project file and reuse its repository, teams and profile names. If you keep the file and it conflicts with another one, or its approval code is no longer set up, `factory:up` asks the running database which project is archived. With the stack stopped it refuses: run `pnpm stack:up` first, or remove the file. After the next `factory:up`, read earlier tickets and diffs with `--project <UUID>`. The launcher skips setup and starts no worker or runner for it.

## Check stored projects

With the terminal login above and the migrated database running, use these commands even if the services are stopped or a project file is missing.

```sh
node deploy/local/factory.ts project inventory
node deploy/local/factory.ts project idle
```

A project whose setup was interrupted stays in `provisioning` and holds up backups and new projects. Start the factory with its project file to finish it. If nobody will finish it, give it up with `node deploy/local/factory.ts project abandon <project UUID>`. That changes no project that has finished its setup.

`inventory` prints JSON with a `projects` list and an `idle` flag. Each standard project has a `projectId`, `lifecycle`, `version`, `openWork` flag and `openKinds` list. The list of projects includes archived projects. The overall `openKinds` and `idle` also cover evaluation projects.

Both commands name the kinds of work still open. These can be intakes, items, runs, deliveries, turns, approvals or effects. An effect can remain unsettled after its ticket ends. A plan with no pending step or invocation does not count.

`idle` exits with 0 for idle, 2 for open work and 1 if it could not complete the check. **Neither command closes admission.** A new ticket can otherwise start as soon as its project has been checked.

An ended item with a retained stage turn still counts as work. The worker checks outstanding operations once a minute. After a verified push and pull request, it can give back the turn if no merge was sent or every attempt was refused. It checks that the branch still has the same commit and that the same pull request is open or closed without a merge. If GitHub is unavailable, the worker tries again on the next check. If GitHub rejects the login or access, the worker reports that the operation needs the owner.

If it reports that an operation needs the owner, check the change on the code host. To accept a matching result or abandon the remaining unsent steps after proof, use your owner login and the IDs from the recovery report.

```sh
node deploy/local/factory.ts project recheck PROJECT OPERATION
```

The first line of the answer says whether the command settled the operation, recorded something or only looked. It checks GitHub again for uncertain writes and prior absences. With your login it also accepts an exact match of a write that was still open. Later edits to verified steps do not block settlement. It sends no writes to the code host. A missing reply or conflicting result leaves the turn held. Only a matching result or authoritative absence can settle an uncertain call. After `Settled.`, the worker checks workflow closure and host cleanup before releasing the turn.

### Answer a push that was found late

A push can land after the factory had given it up, or the ticket's branch can show another commit than the planned one. The command then shows the repository, the branch, the commit that was found and the planned one. Answer with the commit that it showed:

```sh
node deploy/local/factory.ts project recheck PROJECT OPERATION accept COMMIT
node deploy/local/factory.ts project recheck PROJECT OPERATION by-hand COMMIT
```

- `accept` records the push as this ticket's push. It isn't possible if the commit isn't the approved one, its approval no longer stands or a rule refused it. The command says so.
- `by-hand` records that you dealt with the push yourself. It also works once the branch is gone.

GitHub is read again before the answer is stored. If the branch shows something else by then, nothing is stored. Either way the ticket keeps its status, the factory opens no pull request for it, and nothing changes on GitHub. The answer is stored with your name and the time, and it is final. The operation then no longer blocks an archive.

### When a ticket is waiting

A ticket stays received while the factory retries sending its start or saving its text. After a merge the factory gives the target checks two hours before warning that it has no result. It keeps checking automatically and accepts an explicit report of no checks after ten minutes.

The worker checks workflow history every minute. Once it confirms that the workflow and its children have closed and cleanup is complete, it resumes the same ticket automatically. Missing history can also mean the server or namespace changed. The factory waits and checks again because work may still be running. If the stored start or position is missing, the worker logs which ticket it cannot recover and leaves it open.

If Temporal history is missing, check the server and namespace and restore history if possible. If you accept that missing workflows could still run and publish, use the current item revision and the exact reason below. Replace both occurrences of ITEM. This also works after the item has ended. Known open workflows, a busy host and unsettled shipments still prevent release.

```sh
node apps/cli/src/main.ts --project PROJECT cancel ITEM "End ITEM even though its workflows may still run and publish" --revision REVISION
```

## See the board

The board is optional. Startup works offline and uses the installed board, unless you ask for the newest one. If the board is missing or fails a check, the factory says why and runs without it. You can still work in the terminal.

Once `pnpm factory:up` has made the private folders, install the latest release or choose a version to go back to.

```sh
pnpm factory:board install
pnpm factory:board install 1.0.0
```

The installer checks the download against the SHA-256 published by GitHub for `acharapakha/factory-web`. It keeps each release under `~/.factory/clients/web/<version>` and switches the `current` link only after all checks pass. Installing the same version again repairs a damaged board. If the factory runs, the command then ends the running board, and the factory starts the installed one within seconds. Otherwise the board starts with the next start of the factory. With `FACTORY_BOARD_APP` set, nothing is ended. Sign-ins stay in `~/.factory/board`.

If a new board does not start, it stays off and the factory goes on. Install the earlier version to bring it back. The factory starts an ended board only three times in one run, and each install while it runs uses one of them. Once the board stays off, also stop the factory and start it again.

To get the newest release as part of a start, add the option.

```sh
pnpm factory:up --newest-board
```

The start installs the newest release before it picks the board, if that release is newer than the installed one and fits this factory. It never goes back to an older version. If GitHub doesn't answer within 30 seconds, or the release doesn't fit or is damaged, the start says so in one line and goes on with the installed board. With `FACTORY_BOARD_APP` set, nothing is downloaded.

Open `http://factory.localhost:8093`. It shows what waits for your approval, what needs you for something else, what is under way and what has ended. It asks again every five seconds while you look at it, and says so when it doesn't know. Open a card to see the exact change, and the agent time and tokens so far. It only shows: you approve in the terminal, with the command that stands below the change.

The first time, a browser needs a one-time code. Run this in a second terminal and enter what it prints within five minutes:

```sh
pnpm factory:board
```

The browser stays signed in for 30 days, also after a restart. If the board ends or can't start, the rest of the factory goes on. The board is started again up to three times, after 5 seconds, 30 seconds and 2 minutes. If it then stays off, a line in the factory's terminal says why and how to get it back. To sign out every browser, remove `~/.factory/board/sessions.json`. The board has a login of its own. This ends it until the next start:

```sh
FACTORY_LOGIN_ROOT="$HOME/.factory/logins" node apps/api/src/main.ts login revoke factory-board
```

Earlier versions used the login `web` on the `api` channel for the board. On startup the factory revokes that login once and prints a line when it does. A login named `web` on another channel stays active.

### Testing a board build

Set `FACTORY_BOARD_APP` to a trusted build folder for both `pnpm factory:up` and `pnpm factory:board`. This overrides the installation and runs local code with the board login. Use it only for development or tests.

Release `v1.0.0`, for example, supplies `factory-web-1.0.0.tgz`, a gzip-compressed ustar archive with ordinary files and directories only. At its root are `main.js`, `page/` and `factory-client.json`.

```json
{ "client": "web", "version": "1.0.0", "start": 1, "contract": "1.0.0", "program": "main.js" }
```

`contract` is the minimum client contract version, with the same major as the factory. With `start` set to 1 the launcher runs `node main.js` with `FACTORY_API_URL`, `FACTORY_TOKEN`, `FACTORY_PROJECT`, `FACTORY_BOARD_PORT` and `FACTORY_BOARD_ROOT`. The board prints a line beginning with `Board ready: ` and stops on SIGINT or SIGTERM. `node main.js code` needs only the port and root and prints a sign-in code.

## Device logins

For a separate owner login, run `login create desk --channel macos` or `login create phone --channel ios` with the same login root and API program as above. The board uses `--channel web`. A new owner login defaults to `api`. You can also specify `--channel api`. Keep the printed credential private.

`login list` shows the channel or the delegated program. Creating the same device again replaces its credential and preserves its channel or delegation. Use a new name to change either. Only programs use `--via`.

## A login for your chats

Create and configure the login as described in [Let an agent use the factory](#let-an-agent-use-the-factory). With it a chat can also ask for another project, by repository and Linear team. What a chat starts is recorded under its login's name. The login lasts 30 days, and the same command replaces it. To end it at once, run `login revoke chats` with the same login root and your own login. An agent that runs as your user can also read your files, so keep your own login where chats don't look.

An earlier version of the factory can't read any login once this one exists, and revoking it isn't enough, because its entry stays in the file. To keep a way back, run `cp -p "$HOME/.factory/logins/logins" "$HOME/.factory/logins/.before-chats"` before you make it, and put that copy back over `logins` with the factory stopped before you start the earlier version: logins made or renewed since then are gone, and those revoked since then work again, so revoke them once more.

## Download npm packages from an authenticated registry

Add a single npm registry to the owner project file under the factory home.

```yaml
npmRegistry:
  url: https://packages.example.org/repository/npm/
  credential: team-read
  privateNetwork: true
```

Use a lowercase DNS name with HTTPS on port 443 and a slash after any registry path.
Set `privateNetwork: true` for a registry on a routed private IPv4 network reachable from Docker, or `false` for a public registry.
Use a certificate trusted by the proxy container.
Choose a credential name of up to 64 letters, digits, hyphens or underscores, starting with a letter or digit.

Keep the factory home owner-only (mode 0700).
Create `proxy/npm-credentials` inside it with mode 0755, and put the registry's read-only Bearer token in a regular file named `team-read` there.
Use mode 0644 on that file so the dedicated proxy user can read it inside the mount.
Keep only the token on the line, without a `Bearer` prefix, using 8 to 4096 characters.
Replace it by rename to rotate it for subsequent downloads.
The proxy keeps the token out of the sandbox, environment builds and settings files.

Inside a container run or an environment build, use `npm install --registry=http://npm.proxy.invalid/ --no-audit`.
A project can also set this URL for a scope in its repository's `.npmrc`, for example `@team:registry=http://npm.proxy.invalid/`.
Use the same registry setting when creating a lockfile that will be installed in the container.
For an existing lockfile with absolute URLs to the upstream registry, regenerate it using the proxy URL.
The npm server must serve both metadata and archive downloads from the configured HTTPS URL prefix.
If it redirects downloads to another endpoint or advertises archives elsewhere, configure the registry to serve them directly.
The proxy accepts packuments up to 4 MiB and queues up to 64 npm requests behind eight active downloads.
If the queue fills, reduce npm's `maxsockets` and retry.
Use a container environment for this setting.

## Run the agents' commands on this Mac

A project can do without a container, for work that needs the tools of your Mac, such as Xcode. Write this into its project file yourself before its first start, or move the project while the factory runs, as below.

```yaml
environment:
  run: machine
  readable: [~/.nvm/versions/node]
  commands:
    build: swift build --disable-sandbox --build-system native
    test: swift test --disable-sandbox --build-system native
```

- Each command runs under the Mac's sandbox. It reads the ticket's checkout, the system and developer tools, Homebrew without its `etc` and `var`, and the folders that `readable` names. It can't read the factory's folder or the rest of your home. `readable` can't name a folder that holds Homebrew's `etc` or `var`.
- Commands have none of your logins. A tool or a private registry that needs one fails, and `npmRegistry` is refused.
- An agent that writes code can't call a server it starts itself.
- A test run that reproduces a bug can, and it then reaches every program on this Mac that listens on a port from 49152 up. So the factory's own ports must lie below that.
- Such a project has one ticket open at a time, also while that one is being delivered and verified. This keeps things calm; it is not a safety rule. A repair of a failed `main` branch can run beside the ticket. Two at once could find a fixed port in use; as far as the code shows, nothing is damaged.
- `image`, `dockerfile`, `devcontainer`, `tools` and `instructions` are refused beside `run: machine`: they only shape a container.
- A tool that starts a sandbox of its own, as SwiftPM does, needs it turned off. SwiftPM also needs its native build system here, as above.

### Move a project while the factory runs

```sh
factory project place <project-id>
factory project place <project-id> mac --readable ~/.nvm/versions/node --test "swift test"
factory project place <project-id> sandbox
```

- The first line only shows where new tickets work, with the folders and commands.
- A move shows in plain words what agents can do there. It happens only after you confirm exactly that.
- Without a terminal, the command prints these words with a digest and the command ID. Repeat it with both within five minutes: `--command-id <id> --yes <digest>`.
- Folders and commands that you don't name are those of the project file.
- Only your own login can do this. The login of an agent or a chat is refused.
- It counts for tickets that start afterwards. Open tickets end where they began.
- Your last choice holds after a restart, and over the project file if that says something else. The project's entry then says so.
- The file stays as it is, so the image and its setup are ready when you move back.
- A named folder must be there when you move. If it is gone later, the next ticket stops and the runner's log says which one.
- On a computer that isn't a Mac the move is refused.

## Good to know

- **Keep an account's address out of everything the factory publishes.** You don't have to: the factory works without it. If you want it, write one line for each account, at most 16, into `~/.factory/runner/account` with mode 0600, like `claude: you@example.com` or `codex: other@example.com`, with plain addresses of at least eight characters. Then restart. Every output is checked for these addresses, ignoring letter case. A line in another form is left out.
- New project files and the example use `internet: open` by default. Sandboxes and environment builds ignore `allowedHosts` in this mode and can reach the public internet over HTTP and HTTPS. This computer, the local network and cloud metadata addresses stay out of reach.
- Set `internet: listed` to allow only HTTPS to hosts in `allowedHosts`. Files without an `internet` key still use this mode. If the list is absent, only `project.yaml` inherits the comma-separated `FACTORY_ALLOWED_HOSTS`. For no network, use `internet: listed` with `allowedHosts: []` and omit `npmRegistry`. Edits apply to new sandboxes. Existing sandboxes keep their grants.
- A stack that already ran before the start keeps running after it.
- `FACTORY_PORT` is the first of the four ports that the factory uses (default `8090`). Choose it before the first start and keep it: open tickets stay with it, and so does the address of the API.
- Each project runs with one repository, a worker and a runner. If either process ends by itself or can't start, its partner stops, and the factory starts both again after 5 seconds. Open tickets go on from their last safe point. Other projects keep running. If they end again, the factory tries after 30 seconds and then after 2 minutes. After the fourth end it stops trying, unless they ran for 10 minutes in between. `project list` then gives the reason. Put it right and start the factory again. If the checkout changed since the start, its programs can't join the running ones, and the reason says so.
- Finished turns leave files in `~/.factory/data`. Only the Git copies of ended tickets are removed.

`scripts/factory-up.test.ts` covers setup from an empty home, and `scripts/factory-up-tickets.test.ts` covers open tickets through restarts and updates. Both use stand-ins.

Use `scripts/find-project.ts` by hand to verify a known GitHub repository and Linear team. Use `scripts/check-log.ts` to verify that the scanner can read a known failed GitHub check.
