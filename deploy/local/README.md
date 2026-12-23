# Start the factory on your machine

`pnpm factory:up` starts everything and keeps it running until you press Ctrl-C: the local stack, the database migration, the project's setup, the API, the proxy, the worker and the runner. If something is missing, it starts nothing, lists everything at once and says how to fix it.

You do four steps. Run every command from the repository's folder.

## Before the first step

You need Node 26, pnpm, Docker with Compose (on a Mac: OrbStack), and two programs that you are logged in with: `claude` and `gh`. Claude Code also needs a plugin that brings Linear's server.

```sh
pnpm install
images/build.sh sandbox-base
pnpm factory:secrets
```

The last command makes the private folders in `~/.factory`. It worked when it prints `The secrets folder is …` and the list of your steps.

## 1. Name the Claude account

Write the e-mail address of the account that `claude` is logged in with. The factory never shows it, and no output of an agent may contain it.

```sh
(umask 077; printf '%s\n' 'you@example.com' > ~/.factory/runner/account)
```

It prints nothing. If the file was there before, close it for others, too: `chmod 600 ~/.factory/runner/account`.

## 2. Set up your approval code

You confirm each merge with a 6-digit code from an authenticator app, on your phone or on this computer, such as Google Authenticator or Apple's Passwords. Only you have it. **Run this yourself, in your own terminal.** Its output is secret: don't let an agent run it or read it.

```sh
FACTORY_SECRETS_ROOT="$HOME/.factory/secrets" node apps/api/src/main.ts stepup enroll
```

The screen leads you through it:

1. Scan the QR code with the app. If the app is on this computer or can't scan it, or the window is too small for it, enter the name `Factory` and the key by hand, as a time-based entry.
2. Type the 6-digit code that the app shows. Your typing stays hidden. You have three tries. After that, delete the new entry from the app and run the command again, because it makes a new key.

It worked when it prints `Approval code saved.` and your recovery codes. One of them replaces the 6-digit code if you lose the app or the device. Store them somewhere safe: they are shown once.

If you run it again, it warns you first. Going on replaces the entry in your authenticator and all recovery codes; Ctrl-C keeps them. Afterwards delete the old Factory entry from your app.

## 3. Write the project file

```sh
cp deploy/local/project.example.yaml ~/.factory/project.yaml
```

Open the copy and replace every value in angle brackets. The comments say what each one is. Linear's teams and organization are named by their IDs, not by their short keys. Linear doesn't show the organization's ID. Write `linear:agent:unknown:unknown`: the first start then stops at step `ticket_tracker` and names the right value. Put it into the file and start again. The file holds no password. The first start asks Linear whether the organization and the teams are right.

Until you start the first ticket you can correct the file as often as you like. After that the project keeps it.

## 4. Start

```sh
pnpm factory:up
```

It worked when it prints:

```text
The factory runs. API: http://127.0.0.1:8090. Stop it with Ctrl-C.
```

After Ctrl-C it ends with `The factory is stopped.` Your data stays. Each start checks the Claude program with two short calls to the real model.

## When something is missing

Each line under `The factory can't start yet:` is one thing to do. Then run `pnpm factory:up` again.

| It says                                                                                   | Do this                                                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `there is no folder …`                                                                    | `pnpm factory:secrets`                                                               |
| `other users can open …` or `Only you may read …`                                         | Run the `chmod` command in the line.                                                 |
| `Write the e-mail address …` or `… must hold one e-mail address and nothing else`         | Step 1.                                                                              |
| `Set up your approval code …`                                                             | Step 2.                                                                              |
| `Write the project file …`, `… still has the example's values …` or `… needs the lines …` | Step 3. The line names the places.                                                   |
| `Docker does not answer`                                                                  | Start Docker.                                                                        |
| `Docker has no Compose plugin`                                                            | Install Docker Compose.                                                              |
| `Docker must run on this machine …`                                                       | Choose a local engine with `docker context use`.                                     |
| `There is no image sandbox-base:local`                                                    | `images/build.sh sandbox-base`                                                       |
| `Docker gives images built here no digest`                                                | Turn on the containerd image store in Docker's settings, then build the image again. |
| `The Claude program is not installed`                                                     | Install Claude Code, run `claude` and enter `/login`.                                |
| `GitHub's program gh is not installed`                                                    | Install it and run `gh auth login`.                                                  |
| `No Claude plugin brings Linear`                                                          | Install a plugin with Linear's server in Claude Code and log in to it.               |
| `The secret scanner can't be fetched`                                                     | Check the network, then run the command in the line to see why.                      |
| `Node … is too old`                                                                       | Use Node 26.                                                                         |
| `Unset …`                                                                                 | Remove that variable from your shell. It is for tests.                               |
| `An earlier start still runs …`                                                           | Run the `kill` command in the line.                                                  |
| `The proxy's container of an earlier start is still there`                                | `docker rm -f factory-proxy`                                                         |
| `… can't be used. Project file, line …`                                                   | Step 3. Correct that line.                                                           |
| `The factory runs from its Git repository …`                                              | Clone the repository with Git. A download without `.git` doesn't work.               |
| `Another login command runs …`                                                            | Wait for it. If none runs, run the `rmdir` command in the line.                      |
| `Another program uses port …`                                                             | Stop that program, or see `FACTORY_PORT` below.                                      |

Other messages before anything starts:

- **`Another start of the factory runs …`** Use the terminal where it runs, or stop it there.
- **`The local stack runs only in part …`** Run `pnpm stack:down`, then start again.
- **`No login can be made in …`** Run the command in the line. It says what is wrong with that folder.
- **`… differs from the local stack's own setting`** The stack's password was changed after the first start. Set it back.

## When it stops by itself

If one program ends, all of them stop. The last line names the program and its reason. These are the likely ones:

While a ticket is open, a problem with Claude stops only the runner: see the next section.

- **`runner … Claude is not logged in …`** Run `claude`, enter `/login`, and start again.
- **`runner … Claude's service didn't answer …`** Check the network, then start again.
- **`runner … The Claude program was not found, or it doesn't tell its version …`** Run `claude --version`. Install or update Claude if it fails.
- **`runner … The check failed for a reason that is not known here …`** Start again. If it fails again, run `claude` yourself and see what it says.
- **`runner … usage limit …`** `/usage` in `claude` shows when it ends.
- **`runner … Install the version that last passed …`** Claude updated itself, and the new version is not safe to use here.
- **`project setup … Setup failed at step …`** The line says what to check: the login of `gh` for `repository_copy`, Linear for `ticket_tracker`, `claude --version` for `runtime_release`.
- **`project setup … The address of your Claude account appears in this repository …`** Git shows the address of every author, and an agent that reads yours ends its ticket. Use another Claude account or another repository for now.
- **`project setup … The project has another run slot …`** You changed `profileId` or `FACTORY_PORT`. Put the earlier value back. If no ticket was started yet, you can also give the file a new `projectId`.
- **`project setup … The project file changed …`** Tickets were already started with the earlier file. Put the earlier values back. For new values, end the open tickets and give the file a new `projectId`.
- **`database migration … only build … can end the open tickets`** You updated the factory while a ticket was open. Run the `git checkout` in the line, end the ticket, then update again.
- **`API …` or `worker …` about the database** The database stopped. Look at it with `pnpm stack:logs`.

## When something changed while a ticket is open

A ticket keeps the versions it started with. Claude updates itself, so a start can find another one. The factory then starts anyway, and the line `Open tickets keep what they started with …` says what is different and how to go back.

- **Claude, the sandbox image or the model changed:** `status`, `approve`, `reject` and `cancel` work. An agent's next turn is refused, and that ends its ticket.
- **Claude can't be used at a start:** its new version fails the check, it is logged out, or its plan has reached a limit. The factory says `The factory runs without its runner`, and the line above says why and what to do. `status` and `cancel` work, but no agent does: a step that needs one fails after a minute, and that can end the ticket. Stop the factory, put Claude right and start again.
- **The factory itself changed:** it says `The factory runs without its worker`. `status` works. Your decisions are stored, and take effect when the earlier version runs again.

Once no ticket is open, the next start takes what is installed.

## After a crash

After a crash of `pnpm factory:up` itself, the parts it started can live on. The next start names them and how to stop them. It stops nothing by itself.

## Start a ticket

In a second terminal, make a login for the command line once, then use it:

```sh
export FACTORY_API_URL=http://127.0.0.1:8090
export FACTORY_TOKEN="$(FACTORY_LOGIN_ROOT="$HOME/.factory/logins" node apps/api/src/main.ts login create terminal)"
node apps/cli/src/main.ts --project <projectId> start <ticket>
```

`status <item>` tells how far it is, and at the end whether it was delivered, failed (and why) or cancelled. `approve <approval>` shows the change and asks for your code. Nothing is merged before that. After it the change is shipped: it is merged when the checks are green. `reject <approval> "<reason>"` ends the work without a merge. For another attempt, change the ticket and start it again. Put `node apps/cli/src/main.ts --project <projectId>` before each of these.

## Good to know

- `FACTORY_ALLOWED_HOSTS` lists the hosts that sandboxes may reach, separated by commas. Without it they reach none.
- A stack that already ran before the start keeps running after it.
- `FACTORY_PORT` is the first of the three ports that the factory uses (default `8090`). Choose it before the first start and keep it: open tickets stay with it, and so does the address of the API.
- One project with one repository runs at a time.
- Finished turns leave files in `~/.factory/data`. Only the Git copies of ended tickets are removed.

`scripts/factory-up.live.ts` proves this page from an empty home, with stand-ins for Claude, GitHub and Linear.
