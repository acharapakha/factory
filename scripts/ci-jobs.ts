// Chooses which of the long jobs in ci.yml a change can affect, and checks at the end that exactly those ran.
//   node scripts/ci-jobs.ts select <event> <file>   prints the jobs as JSON
//   node scripts/ci-jobs.ts gate <event> <file>     reads the results of all jobs (`toJSON(needs)`), and prints PASSED
//                                                   only when they are right
// The file holds the changed paths, each ended by NUL. Only a pull request and a merge queue need it.
// What a job depends on is read from the job itself: the files that its steps name, what those import and start, and so
// on. No list has to be kept up to date by hand. A change that this can't place runs everything, and so does main.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, matchesGlob, normalize } from "node:path";
import { isDeepStrictEqual } from "node:util";

/** These test one change, compared with what it goes into. Every other run tests all there is. */
const isChange = (event: string) => event === "pull_request" || event === "merge_group";

type Entry = Readonly<Record<string, string>>;
/** For each job its matrix entries that must run. A job without a matrix has one entry, or none. */
export type Jobs = Record<string, Entry[]>;

/** The whole factory, once for each program and case. ci.yml takes its matrix from here. */
export const live: readonly Entry[] = [
  { test: "factory-up" },
  { test: "factory-up-tickets" },
  { test: "runner-session" },
  // A start of the whole factory takes most of a proof, so each has a machine of its own.
  { test: "first-ticket-helpers", part: "replay" },
  { test: "first-ticket-helpers", part: "restart" },
  { test: "first-ticket-helpers", part: "cancel" },
  { test: "first-ticket-helpers", part: "scope" },
  { test: "first-ticket-helpers", part: "timeout" },
  { test: "first-ticket-helpers", part: "limit" },
  { test: "first-ticket", "worker-dies": "after the push" },
  { test: "first-ticket", "worker-dies": "before the push" },
  { test: "first-ticket", "worker-dies": "before the opening" },
  { test: "first-ticket", "worker-dies": "during the join" },
  { test: "projects", part: "beside" },
  { test: "projects", part: "crash" },
  { test: "projects", part: "restore" },
  { test: "projects", part: "update" },
];

/**
 * The live runs type their commands into the terminal program. It speaks to the factory only through the API's contract,
 * whose change runs everything. Its proofs against the real API and database are in isolation, which follows it as it
 * follows everything else. So a change of the terminal program alone runs those proofs and the program's own tests, and
 * not each live run that types into it. main runs them all after the merge, so nothing may be
 * installed from a main whose ci-ok did not pass.
 */
const TERMINAL = "apps/cli/src/";
/** These start stand-ins for the factory's programs, so a program that they only name isn't a part of them. */
const STAND_INS = ["local-stack", "launcher-tests", "trace-storage"];
/** The step that starts the live run of the entry. Each entry adds its own script. */
const LIVE_SCRIPT = /scripts\/\$\{TEST\}\.live\.ts/;
const SHELL = "packages/platform-db/tests/postgres.sh";

const unique = <T>(all: Iterable<T>) => [...new Set(all)];
const isTest = (path: string) => /(^|\/)tests?\/|\.(test|live|postgres|conformance|sandbox)\.\w+$/.test(path);
const isCode = (path: string) => /\.(ts|mts|mjs|js|sh|py|ya?ml)$|(^|\/)Dockerfile$|\/[\w-]+$/.test(path);

const tracked = () =>
  execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 1e8,
  })
    .split("\0")
    .filter((path) => path && existsSync(path) && statSync(path).isFile());

/** What each file names, and what can be reached from there. */
function graph() {
  const files = new Set(tracked());
  const all = [...files];
  const units = all.filter((path) => path.endsWith("/CHARTER.md")).map((path) => dirname(path));
  const holders = new Set(units);
  /** The nearest folder above with a charter. */
  const unitOf = (path: string) => {
    let folder = dirname(path);
    while (folder !== "." && !holders.has(folder)) folder = dirname(folder);
    return folder === "." ? undefined : folder;
  };
  const folders = new Map<string, string[]>();
  for (const path of all)
    for (let folder = dirname(path); folder !== "."; folder = dirname(folder)) {
      const list = folders.get(folder) ?? [];
      list.push(path);
      folders.set(folder, list);
    }
  const below = (folder: string) => folders.get(folder) ?? [];
  const holding = new Set(
    units.flatMap((unit) => {
      const above: string[] = [];
      for (let folder = dirname(unit); folder !== "."; folder = dirname(folder)) above.push(folder);
      return above;
    }),
  );
  /** Where a workspace name leads, read from each package's exports. */
  const names = new Map<string, string>();
  const packages = new Map<string, string>();
  for (const manifest of all.filter((path) => /^(apps|packages)\/[^/]+\/package\.json$/.test(path))) {
    const { name, exports = {} } = JSON.parse(readFileSync(manifest, "utf8"));
    packages.set(name, dirname(manifest));
    for (const [key, target] of Object.entries(exports))
      names.set(join(name, key), join(dirname(manifest), String(target)));
  }

  const read = new Map<string, { imports: string[]; starts: string[] }>();
  /** The files that a text names. A folder stands for all files in it, and a variable for any name. */
  function named(text: string, folder: string, script = false, precise = false): string[] {
    const found: string[] = [];
    // A program that reads a folder doesn't start the tests and commands in it. A command does.
    // Whoever names a whole unit or package says nothing about one file in it.
    const vague = (path: string) => precise && (holders.has(path) || holding.has(path) || path.split("/").length < 3);
    const inside = (path: string) =>
      (vague(path) ? [] : below(path)).filter((each) => !script || !/\.(test\.\w+|sh)$/.test(each));
    // A pattern in a program is data for it, such as a rule about paths. In a command it stands for files.
    const plainText = script ? text.replace(/[\w./-]*\*[\w./*-]*/g, " ") : text;
    // What a variable holds can be a path, too.
    const known = `${plainText}\n${plainText.replace(/\$\{[^{}]*\}|\$\w+/g, "*")}`;
    for (const token of unique(known.match(/[\w@./*-]+/g) ?? [])) {
      if (!token.includes("/")) {
        // A name alone is a file beside the one that names it.
        if (token.includes(".") && files.has(join(folder, token))) found.push(join(folder, token));
        continue;
      }
      const workspace = /^@acharapakha\/factory-[^/]+/.exec(token)?.[0];
      if (workspace !== undefined) {
        const file = names.get(token);
        const whole = packages.get(workspace);
        // A name that no export explains could be any file of the package.
        found.push(...(file ? [file] : whole && !precise ? below(whole) : []));
        continue;
      }
      // What stands before the first slash may be the root of the repository.
      const path = token.replace(/^(\*?\/)+/, "");
      const start = path.replace(/[^/]*\*.*$/, "");
      // A test starts a program in its package, and names a file from there.
      const home = normalize(join(/^(apps|packages)\/[^/]+/.exec(folder)?.[0] ?? ".", path));
      if (files.has(home)) found.push(home);
      for (const base of unique([".", folder])) {
        const plain = normalize(join(base, start)).replace(/\/$/, "");
        // The folder that a program works in, or one above it, says nothing about what it reads there.
        if (/^[./]*$/.test(start) || plain.startsWith("..")) continue;
        if (files.has(plain)) found.push(plain);
        else if (path !== start) {
          const pattern = normalize(join(base, path)).replace(/\/$/, "/**");
          found.push(...inside(plain).filter((each) => matchesGlob(each, pattern)));
        } else if (plain.includes("/") && !holding.has(plain)) found.push(...inside(plain));
      }
    }
    return unique(found);
  }
  const textOf = (path: string) =>
    readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => !(/\.[mc]?[jt]s$/.test(path) ? /^\s*(\/\/|\/?\*)/ : /^\s*#/).test(line))
      .join("\n");
  function edges(path: string) {
    const known = read.get(path);
    if (known) return known;
    const script = /\.[mc]?[jt]s$/.test(path);
    const text = textOf(path);
    const imported = script ? (text.match(/(?:\bfrom|\bimport)\s*\(?\s*["'][^"']+["']/g) ?? []).join("\n") : "";
    const made = { imports: named(imported, dirname(path), script), starts: named(text, dirname(path), script) };
    read.set(path, made);
    return made;
  }

  /** Everything that a change could reach these files through. */
  function reach(roots: readonly string[], options: { terminal: boolean; standIns: boolean }): Map<string, string> {
    const reached = new Map<string, string>();
    const widened = new Set<string>();
    const next = roots.map((path) => ({ path, from: "" }));
    // The list grows while it is read.
    for (const { path, from } of next) {
      if (reached.has(path) || path === SHELL || (!options.terminal && path.startsWith(TERMINAL))) continue;
      reached.set(path, from);
      const program = /\.[mc]?[jt]s$/.test(path);
      const add = (paths: readonly string[]) => {
        // A command starts a test, and so can another test. A program that names one doesn't.
        for (const each of paths)
          if (!reached.has(each) && !(program && !isTest(path) && /\.test\.\w+$/.test(each)))
            next.push({ path: each, from: path });
      };
      const unit = unitOf(path);
      if (unit !== undefined && !options.standIns) {
        // A unit reads its own files in ways that no import shows. A test's helpers are named, its data often isn't.
        const tests = path.startsWith(`${unit}/tests/`);
        const part = tests ? `${unit}/tests` : unit;
        if (!widened.has(part)) {
          widened.add(part);
          add(below(part).filter((each) => (tests ? !isCode(each) : !each.startsWith(`${unit}/tests/`))));
        }
      }
      // A change of a workflow runs everything, so what it names doesn't matter.
      if (!isCode(path) || path.startsWith(".github/")) continue;
      // Rules and workflows start nothing, though some of them list paths. Their imports are all that they need.
      const pure = /^packages\/(domain|contracts|features)\//.test(path) && !path.includes("/tests/");
      const { imports, starts } = edges(path);
      // A shell script starts what it names, and so does the program that it starts. A test names a stand-in's original.
      const real = !options.standIns || !program || (from.endsWith(".sh") && !isTest(path));
      add(pure ? imports : real ? starts : [...imports, ...starts.filter((each) => !each.endsWith(".ts"))]);
    }
    return reached;
  }
  /** The files that at least one program, test or command names. Of any other file nobody knows who reads it. */
  function used(): Set<string> {
    const found = new Set<string>();
    // The test of this choice names paths as examples and reads none of them.
    for (const path of all.filter((each) => isCode(each) && each !== "scripts/ci-jobs.test.ts"))
      for (const each of named(textOf(path), dirname(path), /\.[mc]?[jt]s$/.test(path), true))
        if (each !== path) found.add(each);
    // The test runner finds a snapshot by the name of its test.
    for (const path of all) if (path.endsWith(".snapshot") && files.has(path.slice(0, -9))) found.add(path);
    return found;
  }
  return { files, named, reach, used, below };
}

/** The text of one job in ci.yml, without its comments. */
function job(ci: string, name: string): string {
  const text = ci.split(`\n  ${name}:\n`)[1]?.split(/\n {2}\w/)[0];
  if (text === undefined) throw new Error(`ci.yml has no job ${name}`);
  return text.replace(/^\s*#.*$/gm, "");
}

/** What the steps of a job name, but for what they only lint, with the scripts of the packages that they run. */
function rootsOf(text: string, { named }: ReturnType<typeof graph>): string[] {
  const roots = named(text.replace(/uses: .*|shellcheck .*/g, ""), ".");
  for (const [, name = "", script = ""] of text.matchAll(/pnpm --filter (\S+) run (\S+)/g)) {
    const [manifest] = named(`${name}/package.json`, ".").filter((path) => path.endsWith("/package.json"));
    const command = manifest && JSON.parse(readFileSync(manifest, "utf8")).scripts?.[script];
    if (!manifest || !command) throw new Error(`No script ${script} in ${name}`);
    roots.push(...named(command, dirname(manifest)));
  }
  return unique(roots);
}

/** Each job and entry with everything that it depends on, and what anything at all is known to use. */
type Dependencies = { jobs: { job: string; entry: Entry; files: Map<string, string> }[]; used: Set<string> };
let read: Dependencies | undefined;
export function dependencies(): Dependencies {
  if (read) return read;
  const all = graph();
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  const found: Dependencies["jobs"] = [];

  const parts = execFileSync("bash", [SHELL, "--files"], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.split(" "));
  const proofs = parts.map(([, file = ""]) => file);
  // What the script itself needs, such as the migration. The proofs that it lists belong to one part each.
  const shared = all
    .named(readFileSync(SHELL, "utf8").replace(/^\s*#.*$/gm, ""), ".")
    .filter((path) => !proofs.includes(path));
  for (const part of unique(parts.map(([name = ""]) => name)))
    found.push({
      job: "isolation",
      entry: { part },
      files: all.reach([...shared, ...parts.filter(([name]) => name === part).map(([, file = ""]) => file)], {
        terminal: true,
        standIns: false,
      }),
    });

  const start = rootsOf(job(ci, "live-path").replace(LIVE_SCRIPT, ""), all);
  const reached = new Map<string, Map<string, string>>();
  for (const entry of live) {
    const script = `scripts/${entry.test}.live.ts`;
    if (!all.files.has(script)) throw new Error(`${script} is missing`);
    const files = reached.get(script) ?? all.reach([...start, script], { terminal: false, standIns: false });
    reached.set(script, files);
    found.push({ job: "live-path", entry, files });
  }
  // The job images checks the types of its whole folder, and an agent installs this repository there.
  const { scripts = {} } = JSON.parse(readFileSync("package.json", "utf8"));
  const installs = ["preinstall", "install", "postinstall", "prepare"].flatMap((name) => scripts[name] ?? []);
  const own: Record<string, string[]> = { images: [...all.below("images"), ...all.named(installs.join("\n"), ".")] };
  for (const name of ["images", "container-runtime", ...STAND_INS])
    found.push({
      job: name,
      entry: {},
      files: all.reach([...rootsOf(job(ci, name), all), ...(own[name] ?? [])], {
        terminal: false,
        standIns: STAND_INS.includes(name),
      }),
    });
  read = { jobs: found, used: all.used() };
  return read;
}

/**
 * A unit's charter is protected, but no long job reads it. The job boundaries does, and it runs for every change. So a
 * charter needs the owner's approval as before, and starts no long job.
 */
const isCharter = (path: string) => /^(apps|packages)\/([\w-]+\/){1,2}CHARTER\.md$/.test(path) && existsSync(path);

/** Text for people. No job but lint reads it. */
const isText = (path: string) => /^docs\/.*\.md$|^[^/]+\.md$|(^|\/)README\.md$/.test(path);

/** A file that somebody must read, though nothing shows who. Its path may be put together while a program runs. */
function isUnexplained(path: string): boolean {
  const { jobs, used } = dependencies();
  if (used.has(path) || path.startsWith(TERMINAL)) return false;
  // The test runner finds the tests of a package and of scripts/ by their names.
  if (/^(apps|packages)\/.*\.(test|live|postgres|conformance|sandbox)\.ts$|^scripts\/[^/]+\.test\.ts$/.test(path))
    return false;
  // The job images checks the types of each program in its folder.
  if (/^images\/.*\.ts$/.test(path)) return false;
  // A job that reads the data of its own tests can hide that another one reads it, too.
  if (/(^|\/)tests?\//.test(path)) return true;
  return !jobs.some(({ files }) => files.has(path));
}

/** The reason why this change runs everything, if there is one. */
export function wholeRun(event: string, changed: readonly string[]): string | undefined {
  if (!isChange(event)) return `a run for ${event}`;
  if (changed.length === 0) return "no changed file was found";
  const owned = readFileSync(".github/CODEOWNERS", "utf8")
    .split("\n")
    .flatMap((line) => /^(?!#)(\S+)\s/.exec(line)?.[1]?.replace(/^\//, "") ?? []);
  for (const path of changed) {
    if (isCharter(path)) continue;
    if (/^(\.github|deploy|packages\/contracts|packages\/platform-db)\//.test(path)) return path;
    if (/(^|\/)(package|tsconfig[\w.]*)\.json$/.test(path) || owned.some((glob) => matchesGlob(path, glob)))
      return `${path} (protected)`;
    if (isText(path)) continue;
    // What used a deleted file can't be seen any more.
    if (!existsSync(path)) return `${path} (deleted)`;
    if (!/^(apps|packages)\/[^/]+\/|^(scripts|images)\//.test(path)) return path;
    if (isUnexplained(path)) return `${path} (nothing shows who reads it)`;
  }
  return undefined;
}

export function select(event: string, changed: readonly string[]): Jobs {
  const whole = wholeRun(event, changed);
  const jobs: Jobs = {};
  for (const { job: name, entry, files } of dependencies().jobs) {
    jobs[name] ??= [];
    const why = whole ?? changed.find((path) => files.has(path) && !isCharter(path));
    console.error(
      `${why === undefined ? "leaves out" : "runs"} ${[name, ...Object.values(entry)].join(" ")}${why === undefined ? "" : `: ${why}`}`,
    );
    if (why !== undefined) jobs[name].push(entry);
  }
  return jobs;
}

type Needs = Record<string, { result: string; outputs: Record<string, string> }>;

/** The folders of the packages whose own tests must run at least: all, or each one with a changed file. */
function packagesOf(event: string, changed: readonly string[]): string[] {
  const all = tracked().filter((path) => /^(apps|packages)\/[^/]+\/package\.json$/.test(path));
  return all
    .map((path) => dirname(path))
    .filter((folder) => !isChange(event) || changed.some((path) => path.startsWith(`${folder}/`)));
}

/**
 * What is wrong with a finished run. A job that was not asked for is skipped, and every other one succeeded. What
 * prepare asked for is worked out again here, since a list that lost an entry looks as good as a whole one.
 */
export function problems(needs: Needs, event: string, changed: readonly string[]): string[] {
  const { prepare } = needs;
  if (prepare?.result !== "success") return ["prepare did not succeed"];
  const jobs = select(event, changed);
  if (!isDeepStrictEqual(JSON.parse(prepare.outputs.jobs || "{}"), jobs))
    return ["prepare did not ask for the jobs that this change needs"];
  const packages: { dir: string }[] | null = JSON.parse(prepare.outputs.packages || "null");
  const left = packagesOf(event, changed).filter((folder) => !packages?.some(({ dir }) => dir === folder));
  if (left.length > 0) return [`prepare left out ${left.join(", ")}`];
  const asked: Record<string, unknown[] | null | undefined> = { ...jobs, package: packages };
  const always = ["prepare", "audit", "lint", "boundaries", "security"];
  const chosen = ["package", "isolation", "live-path", "images", "container-runtime", ...STAND_INS];
  const missing = [...always, ...chosen].filter((name) => !needs[name]).map((name) => `${name} is not a part of ci-ok`);
  return [
    ...missing,
    ...Object.entries(needs).flatMap(([name, { result }]) => {
      const entries = always.includes(name) ? [true] : asked[name];
      if (!Array.isArray(entries)) return [`prepare did not say whether ${name} must run`];
      const wanted = entries.length > 0 ? "success" : "skipped";
      return result === wanted ? [] : [`${name}: ${result} instead of ${wanted}`];
    }),
  ];
}

/** Only the run for one change needs its files, so no other run can fail for want of them. */
function changedFiles(event: string, file: string): string[] {
  if (!isChange(event)) return [];
  const text = readFileSync(file, "utf8");
  const changed = text.split("\0");
  if (changed.pop() !== "") throw new Error("The list of changed files is cut off");
  return changed;
}

if (process.argv[1] === import.meta.filename) {
  const [command, event = "", list = ""] = process.argv.slice(2);
  if (command === "select") console.log(JSON.stringify(select(event, changedFiles(event, list))));
  else if (command === "gate") {
    const found = problems(JSON.parse(readFileSync(0, "utf8")), event, changedFiles(event, list));
    for (const problem of found) console.error(problem);
    if (found.length > 0) process.exitCode = 1;
    else console.log("PASSED");
  } else throw new Error("Expected select or gate");
}
