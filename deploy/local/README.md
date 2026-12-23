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

It prints nothing.

## 2. Set up your approval code

You confirm each merge with a code from an authenticator app. **Run this yourself, in your own terminal.** Its output is secret: don't let an agent run it or read it.

```sh
FACTORY_SECRETS_ROOT="$HOME/.factory/secrets" node apps/api/src/main.ts stepup enroll
```

It shows a secret for your authenticator and asks for a code from it. It worked when it prints `Approval code saved.` and your recovery codes. Keep those somewhere safe: they are shown once.

If you run it again, it warns you first. Going on replaces the entry in your authenticator and all recovery codes; Ctrl-C keeps them. Afterwards delete the old Factory entry from your app.

## 3. Write the project file

```sh
cp deploy/local/project.example.yaml ~/.factory/project.yaml
```

Open the copy and replace every value in angle brackets. The comments say what each one is. Linear's teams and organization are named by their IDs, not by their short keys. The file holds no password.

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
| `Another program uses port …`                                                             | Stop that program, or see `FACTORY_PORT` below.                                      |

Other messages before anything starts:

- **`Another start of the factory runs …`** Use the terminal where it runs, or stop it there.
- **`The local stack runs only in part …`** Run `pnpm stack:down`, then start again.
- **`… differs from the local stack's own setting`** The stack's password was changed after the first start. Set it back.

## When it stops by itself

If one program ends, all of them stop. The last line names the program and its reason. These are the likely ones:

- **`runner … Claude is not logged in …`** Run `claude`, enter `/login`, and start again.
- **`runner … usage limit …`** `/usage` in `claude` shows when it ends.
- **`runner … Install the version that last passed …`** Claude updated itself, and the new version is not safe to use here.
- **`project setup …`** A value in `~/.factory/project.yaml` is wrong, or GitHub or Linear refused the login. The line says which.
- **`api …` or `worker …` about the database** The database stopped. Look at it with `pnpm stack:logs`.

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
