// The factory's own programs with a stand-in for GitHub and one for the ticket tracker. The live runs of the whole
// factory start them in place of the real entries. Everything else is what the owner runs.
//   node scripts/first-ticket-program.ts setup <project file> | find <request> <first file> <project ID> | api | worker | up [--after-update]

import { expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { linearAgentSettings, linearTracker } from "../apps/api/src/bindings/linear-tracker.ts";
import { projectCommand, setupMessage } from "../apps/api/src/bindings/projects.ts";
import { serve as serveApi } from "../apps/api/src/bindings/serve.ts";
import type { TrackerEntry } from "../apps/api/src/bindings/trackers.ts";
import { fileTicketSource } from "../apps/api/tests/stand-ins/ticket-source.ts";
import { OtherBuild, serve as serveWork } from "../apps/worker/src/bindings/service.ts";
import { parseWorkerConfig } from "../apps/worker/src/bindings/worker.ts";
import { diskCodeHost } from "../apps/worker/tests/stand-ins/real-code-host.ts";
import { places, up } from "../deploy/local/factory.ts";
import { findGitHubRepository } from "../packages/connectors/github/src/index.ts";
import { findLinearTeam } from "../packages/connectors/linear-agent/src/index.ts";
import { FakeLinear, ORG } from "../packages/connectors/linear-agent/tests/fake-agent.ts";

/** The other side of the network: the repository, its pull requests and the tickets. */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: The live proof sets this for its child process.
const outside = process.env.FIRST_TICKET_OUTSIDE ?? "";
const first = { owner: "octo", name: "widget", defaultBranch: "main" };
type Repo = Pick<typeof first, "owner" | "name">;
/** The first repository lies in the folder itself, each other one in a folder with its name. */
const folderOf = ({ name }: Repo) => (name === first.name ? outside : join(outside, name));
/** The repository as GitHub spells it. GitHub ignores case, and so must this on every file system. */
const found = ({ owner, name }: Repo): Repo | undefined =>
  [first.name, ...readdirSync(outside)]
    .map((each) => ({ owner: first.owner, name: each }))
    .filter((each) => existsSync(join(folderOf(each), "repository.git")))
    .find((each) => `${each.owner}/${each.name}`.toLowerCase() === `${owner}/${name}`.toLowerCase());
// One pending reading, since each further one makes the pipeline wait a minute. Its own tests cover that wait.
const hostOf = (repo: Repo) => diskCodeHost({ folder: folderOf(repo), repo: { ...first, ...repo }, pendingReads: 1 });
/** What the program gh prints and how it ends, for an account that can write to the repositories in the folder. */
const gh: NonNullable<Parameters<typeof findGitHubRepository>[1]> = async ({ args }) => {
  if (args[0] === "auth")
    return JSON.stringify([{ host: "github.com", active: true, state: "success", login: first.owner }]);
  if (args[1] === "user") return JSON.stringify({ login: first.owner });
  if (args[1] !== "graphql") expect.unreachable();
  const field = (key: string) => args.find((arg) => arg.startsWith(`${key}=`))?.slice(key.length + 1) ?? "";
  const asked = { owner: field("owner"), name: field("name") };
  launcherDies(`in the lookup of ${asked.name}`);
  const viewer = { login: first.owner };
  const repo = found(asked);
  if (!repo) {
    const errors = [{ type: "NOT_FOUND", path: ["repository"] }];
    // gh ends with an error then, and its caller gets the parts of the answer.
    throw { status: "200", scopes: "repo", body: JSON.stringify({ data: { viewer, repository: null }, errors }) };
  }
  const repository = {
    nameWithOwner: `${repo.owner}/${repo.name}`,
    visibility: "PRIVATE",
    isArchived: false,
    isDisabled: false,
    isEmpty: false,
    viewerPermission: "ADMIN",
    defaultBranchRef: { name: first.defaultBranch, target: { oid: "a".repeat(40) } },
  };
  return `HTTP/2.0 200 OK\r\nX-Oauth-Scopes: repo\r\n\r\n${JSON.stringify({ data: { viewer, repository } })}`;
};
/** Claude with Linear's tools, for a workspace of two teams. */
function linear() {
  const fake = new FakeLinear();
  fake.tamper = ({ tool, calledArgs, answer }) => {
    // The workspace that the first project names.
    if (tool === "GetCurrentUser")
      return { answer: JSON.parse(JSON.stringify(answer).replace(ORG.id, "organization")) };
    if (tool !== "ListTeams") return {};
    const asked = calledArgs !== null && typeof calledArgs === "object" && "query" in calledArgs && calledArgs.query;
    const teams = [
      { id: "team-1", key: "EX", name: "Examples" },
      { id: "team-2", key: "DOC", name: "Documents" },
    ]
      .filter(({ key, name }) => [key, name].some((text) => text.toLowerCase().includes(String(asked).toLowerCase())))
      .map((team) => ({ ...team, url: `https://linear.app/${ORG.slug}/team/${team.key}/overview` }));
    const page = { offset: 0, count: teams.length, hasMore: false };
    return { answer: { totalCount: teams.length, page, teams } };
  };
  return fake;
}

const git = (...args: string[]) =>
  execFileSync("git", args, {
    encoding: "utf8",
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  }).trim();
/** A bare copy of one branch, brought up to date by each call. */
function copy({ repository }: { repository: string }, branch: string, path: string): string {
  if (!existsSync(path)) git("clone", "--quiet", "--bare", "--single-branch", "--branch", branch, repository, path);
  git("-C", path, "fetch", "--quiet", repository, `+refs/heads/${branch}:refs/heads/${branch}`);
  return git("-C", path, "rev-parse", `refs/heads/${branch}`);
}

/**
 * Kills this process once, right before or right after a call to the code host, as the file `worker-dies` says. A test
 * that kills from outside hits another moment each time, and the moments differ in what is known afterwards.
 */
function dies(moment: string): void {
  const file = join(outside, "worker-dies");
  if (!existsSync(file) || readFileSync(file, "utf8") !== moment) return;
  rmSync(file);
  process.kill(process.pid, "SIGKILL");
}
/** Kills the launcher once, and this step of it with it, as when the computer loses its power. */
function launcherDies(moment: string): void {
  const file = join(outside, "launcher-dies");
  if (!existsSync(file) || readFileSync(file, "utf8") !== moment) return;
  rmSync(file);
  process.kill(process.ppid, "SIGKILL");
  process.kill(process.pid, "SIGKILL");
}
/** Tells the test when a write was tried and when a look found nothing. A killed process has told it, too. */
const tell = (what: string) => appendFileSync(join(outside, "calls"), `${Date.now()} ${what}\n`);
const mortal = (host: ReturnType<typeof hostOf>): typeof host => ({
  ...host,
  async pushBranch(request) {
    tell("push");
    dies("before the push");
    const sent = await host.pushBranch(request);
    dies("after the push");
    return sent;
  },
  async openPr(request) {
    tell("open");
    dies("before the opening");
    return host.openPr(request);
  },
  async probeRef(request) {
    dies("before the proof");
    const found = await host.probeRef(request);
    if (found.ok && found.result.variant === "absent") tell("no push");
    return found;
  },
  async probePr(request) {
    const found = await host.probePr(request);
    if (found.ok && found.result.variant === "absent") tell("no open");
    return found;
  },
});

const trackers: readonly TrackerEntry[] = [
  {
    ...linearTracker(process.env),
    connect:
      () =>
      ({ connectorInstanceId }) =>
        fileTicketSource(join(outside, "tickets.json"), connectorInstanceId),
  },
];

const [name, ...args] = process.argv.slice(2);
try {
  if (name === "setup" || name === "find") {
    let copied = "";
    const said = await projectCommand([name, ...args], process.env, {
      copy: async ({ repo }, branch, path) => {
        copied = repo.name;
        launcherDies(`in the setup of ${copied}`);
        copy(hostOf(repo), branch, path);
      },
      mergeRule: async () => undefined,
      trackers,
      // The lookup itself is the real one. Only the two programs that it asks answer from here.
      repository: (address) => findGitHubRepository(address, gh),
      team: async (query) => {
        const agent = linearAgentSettings(process.env);
        if (!agent) expect.unreachable("the launcher names no plugin with Linear");
        return findLinearTeam(query, { agent, run: linear().run });
      },
    });
    launcherDies(`after the setup of ${copied}`);
    console.log(said);
  } else if (name === "api") await serveApi(process.env, { trackers });
  else if (name === "worker")
    await serveWork(parseWorkerConfig(process.env), console.error, {
      codeHost: ({ repo }) => {
        launcherDies(`in the start of ${repo.name}`);
        const host = hostOf(repo);
        return {
          ...mortal(host),
          mirrorRepository: async ({ branch, path }) => {
            const revision = copy(host, branch, path);
            dies("during the join");
            return { ok: true, value: { revision } };
          },
        };
      },
    });
  else if (name === "up") {
    if (!(args.length === 0 || (args.length === 1 && args[0] === "--after-update")))
      expect.unreachable("Unknown arguments of up");
    // The whole start as the owner runs it. Only GitHub and Linear are not real, and the build can be another one.
    await up(
      places(),
      process.env,
      (program) => {
        const entries: Record<string, string[]> = {
          "project setup": ["setup", ...program.command.slice(4)],
          "project find": ["find", ...program.command.slice(4)],
          API: ["api"],
          worker: ["worker"],
        };
        // These reach nothing but the factory's own database and services.
        const own = [
          ...["local stack", "database migration", "project inventory", "project abandon"],
          ...["close admission", "reopen admission", "board", "proxy", "runner"],
        ];
        // biome-ignore lint/suspicious/noUndeclaredEnvVars: The live proof sets this for its child process.
        const build = process.env.FIRST_TICKET_BUILD;
        const other = build && "FACTORY_WORKFLOW_BUILD" in program.env ? { FACTORY_WORKFLOW_BUILD: build } : {};
        // With more than one project the name ends with the project's ID.
        const kind = program.name.replace(/ [0-9a-f-]{36}$/, "");
        const args = entries[kind];
        // A new program of the launcher must not reach the real GitHub or Linear from here unnoticed.
        if (!(args || own.includes(kind))) expect.unreachable(`no stand-in is decided for ${program.name}`);
        return args === undefined
          ? program
          : {
              ...program,
              command: [process.execPath, import.meta.filename, ...args],
              env: { ...program.env, ...other, FIRST_TICKET_OUTSIDE: outside },
            };
      },
      args.length ? "after-update" : "start",
    );
  } else throw new Error("Unknown program");
} catch (error) {
  console.error(name === "setup" ? setupMessage(error) : error);
  process.exit(error instanceof OtherBuild ? 75 : 1);
}
