// Chooses which of the long jobs in ci.yml a change can affect, and checks at the end that exactly those ran.
//   node scripts/ci-jobs.ts select <event> <file>   prints the jobs as JSON
//   node scripts/ci-jobs.ts gate <event> <file>     reads the results of all jobs (`toJSON(needs)`), and prints PASSED
//                                                   only when they are right
//   node scripts/ci-jobs.ts readers <event> <file>  prints the cross-package tests as JSON
//   node scripts/ci-jobs.ts early <event> <file>    prints whether the long jobs run before the merge queue, too
// Only pull_request, draft and merge_group need the changed paths, each ended by NUL. BASE names the commit they are
// compared with.
// A proven push needs the release packages. Other pushes and dispatches run everything.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, matchesGlob, normalize } from "node:path";
import { isDeepStrictEqual } from "node:util";

type Reads = Set<string> | "all";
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

/** These start stand-ins for the factory's programs, so a program that they only name isn't a part of them. */
const STAND_INS = ["local-stack", "launcher-tests", "trace-storage"];
/** The step that starts the live run of the entry. Each entry adds its own script. */
const LIVE_SCRIPT = /scripts\/\$\{TEST\}\.live\.ts/;
const SHELL = "packages/platform-db/tests/postgres.sh";

const unique = <T>(all: Iterable<T>) => [...new Set(all)];
const isTest = (path: string) => /(^|\/)tests?\/|\.(test|live|postgres|conformance|sandbox)\.\w+$/.test(path);
const isCode = (path: string) => /\.(ts|mts|mjs|js|sh|py|ya?ml)$|(^|\/)Dockerfile$|\/[\w-]+$/.test(path);

let paths: string[] | undefined;
const tracked = () =>
  (paths ??= execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 1e8,
  })
    .split("\0")
    .filter((path) => path && existsSync(path) && statSync(path).isFile()));

/** What each file names, and what can be reached from there. Whoever names a file that is gone still counts. */
export function graph(gone: readonly string[] = []) {
  const files = new Set([...tracked(), ...gone]);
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
  /** Whoever names a whole unit or package says nothing about one file in it. */
  const whole = (path: string) =>
    !files.has(path) && (holders.has(path) || holding.has(path) || path.split("/").length < 3);
  /** Where a workspace name leads, read from each package's exports. */
  const names = new Map<string, string>();
  const packages = new Map<string, string>();
  for (const manifest of tracked().filter((path) => /^(apps|packages)\/[^/]+\/package\.json$/.test(path))) {
    const { name, exports = {} } = JSON.parse(readFileSync(manifest, "utf8"));
    packages.set(name, dirname(manifest));
    for (const [key, target] of Object.entries(exports))
      names.set(join(name, key), join(dirname(manifest), String(target)));
  }

  const read = new Map<string, { imports: string[]; starts: string[] }>();
  /** The files that a text names. A folder stands for all files in it, and a variable for any name. */
  function named(text: string, folder: string, script = false, mode?: "precise" | "reader"): string[] {
    const found: string[] = [];
    const reader = mode === "reader";
    const precise = mode === "precise";
    const owner = packageOf(folder);
    const unit = reader ? unitOf(join(folder, "file")) : undefined;
    // A program that reads a folder doesn't start the tests and commands in it. A command does.
    const vague = (path: string) => precise && whole(path);
    const inside = (path: string) =>
      (vague(path) ? [] : below(path)).filter((each) => !script || !/\.(test\.\w+|sh)$/.test(each));
    // A pattern in a program is data for it, such as a rule about paths. In a command it stands for files.
    const patternless = script ? text.replace(/[\w./-]*\*[\w./*-]*/g, " ") : text;
    // join(ROOT, "packages", "x.ts") names packages/x.ts.
    const plainText = reader ? `${patternless}\n${patternless.replace(/["'`]\s*,\s*["'`]/g, "/")}` : patternless;
    // What a variable holds can be a path, too.
    const known = `${plainText}\n${plainText.replace(/\$\{[^{}]*\}|\$\w+/g, "*")}`;
    for (const token of unique(known.match(/[\w@./*-]+/g) ?? [])) {
      if (!token.includes("/")) {
        // A name alone is a file beside the one that names it.
        if (token.includes(".") && files.has(join(folder, token))) found.push(join(folder, token));
        if (!script && token.startsWith("*."))
          found.push(...below(folder).filter((file) => matchesGlob(file, join(folder, token))));
        continue;
      }
      const workspace = /^@acharapakha\/factory-[^/]+/.exec(token)?.[0];
      if (workspace !== undefined) {
        if (reader) continue;
        const file = names.get(token);
        const target = packages.get(workspace);
        // A name that no export explains could be any file of the package.
        found.push(...(file ? [file] : target && !precise ? below(target) : []));
        continue;
      }
      // What stands before the first slash may be the root of the repository.
      const path = token.replace(/^(\*?\/)+/, "");
      const start = path.replace(/[^/]*\*.*$/, "");
      // A test starts a program in its package, and names a file from there.
      const home = normalize(join(owner ?? ".", path));
      if (files.has(home)) found.push(home);
      for (const base of unique(reader && owner ? [".", folder, owner, unit ?? owner] : [".", folder])) {
        const plain = normalize(join(base, start)).replace(/\/$/, "");
        // The folder that a program works in, or one above it, says nothing about what it reads there.
        if (/^[./]*$/.test(normalize(start)) || plain.startsWith("..")) continue;
        if (files.has(plain)) found.push(plain);
        else if (reader && plain.includes("/") && below(plain).length) found.push(plain);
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
  const imports = /(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'`][^"'`]+["'`]/g;
  function edges(path: string) {
    const known = read.get(path);
    if (known) return known;
    const script = /\.[mc]?[jt]s$/.test(path);
    const text = textOf(path);
    const imported = script ? (text.match(imports) ?? []).join("\n") : "";
    const made = { imports: named(imported, dirname(path), script), starts: named(text, dirname(path), script) };
    read.set(path, made);
    return made;
  }

  const helpers = new Map<
    string,
    { paths: string[]; imports: string[]; always: boolean; follow: boolean; starts: boolean }
  >();
  function helper(path: string) {
    const known = helpers.get(path);
    if (known) return known;
    const text = textOf(path).replace(/\b(?:import|export)\s+type\s+[^;]+;/g, "");
    const body = text.replace(imports, "");
    const paths = named(body, dirname(path), true, "reader");
    // A program passed to Node as text, as an argument or on stdin, imports from its working directory.
    if (/["'](?:--eval|-e|-)["']|--eval '/.test(text)) {
      const inline = (text.match(/`[^`]*`|--eval '[^']*'|'[^'\n]*'|"[^"\n]*"/g) ?? []).flatMap(
        (literal) => literal.match(imports) ?? [],
      );
      for (const cwd of [packageOf(path) ?? ".", ...paths.filter((file) => folders.has(file))])
        paths.push(...named(inline.join("\n"), cwd, true));
    }
    const starts = /\b(?:spawn|fork|execFile)(?:Sync)?\b/.test(body);
    // A program can be named from the folder that it is started in.
    const programs = starts
      ? [...body.matchAll(/["']([\w-][\w./-]*\.[mc]?[jt]s)["']/g)].map(([, name = ""]) => name)
      : [];
    for (const cwd of paths.filter((file) => folders.has(file)))
      for (const name of programs) if (files.has(join(cwd, name))) paths.push(join(cwd, name));
    // A search reads what its patterns match, from a folder that only the program knows.
    const searches = [...body.matchAll(/\bglobSync\(([^;]*)/g)].map(([, call = ""]) =>
      [...call.replace(/\{[^{}]*\bcwd\b[^{}]*\}/g, "").matchAll(/["'`]([^"'`]*\*[^"'`]*)["'`]/g)].map(
        ([, pattern = ""]) => `**/${pattern.replace(/\$\{[^{}]*\}/g, "*").replace(/^(\.{0,2}\/)+/, "")}`,
      ),
    );
    // A pattern can find a folder, too.
    for (const pattern of unique(searches.flat()))
      paths.push(...all.filter((file) => matchesGlob(file, pattern) || matchesGlob(file, `${pattern}/**`)));
    const root = /(?<!cwd: )new URL\(\s*["'`](\.\.\/){3,}/.test(body);
    const made = {
      paths,
      starts,
      imports: named((text.match(imports) ?? []).join("\n"), dirname(path), true),
      follow: root || isTest(path) || path.startsWith("packages/testkit/") || !/\/(src|generated)\//.test(path),
      // A root alone says nothing about which files the helper reads.
      always:
        /\bls-files\b/.test(body) ||
        searches.some((patterns) => !patterns.length) ||
        /new URL\(\s*`(\.\.\/){3,}\$\{/.test(body) ||
        (root && !paths.length),
    };
    helpers.set(path, made);
    return made;
  }

  // Follow test helpers for their reads. Only a started program also depends on its imports, and on what it starts itself.
  const present = new Set(tracked());
  const code = (file: string) => /\.(?:[mc]?[jt]s|sh)$/.test(file) && present.has(file);
  function readsOutside(test: string): Reads {
    const owner = packageOf(test);
    const found = new Set<string>();
    const next = new Set([test]);
    const programs = new Set<string>();
    function include(file: string) {
      if (packageOf(file) !== owner) found.add(file);
      if (!code(file) || programs.has(file)) return;
      programs.add(file);
      const info = helper(file);
      if (info.follow) next.add(file);
      for (const imported of info.imports) include(imported);
      // Its data counts, and so does what it starts itself. Other code that it names is only text there.
      for (const each of info.paths) if (code(each) ? info.starts : !whole(each)) include(each);
    }
    for (const path of next) {
      const info = helper(path);
      if (info.always) return "all";
      for (const file of info.paths) {
        if (code(file)) next.add(file);
        include(file);
      }
      for (const file of info.imports) if (code(file) && helper(file).follow) next.add(file);
    }
    return found;
  }
  /** Everything that a change could reach these files through. */
  function reach(roots: readonly string[], standIns = false): Map<string, string> {
    const reached = new Map<string, string>();
    const widened = new Set<string>();
    const next = roots.map((path) => ({ path, from: "" }));
    // The list grows while it is read.
    for (const { path, from } of next) {
      if (reached.has(path) || path === SHELL) continue;
      reached.set(path, from);
      const program = /\.[mc]?[jt]s$/.test(path);
      const add = (paths: readonly string[]) => {
        // A command starts a test, and so can another test. A program that names one doesn't.
        for (const each of paths)
          if (!reached.has(each) && !(program && !isTest(path) && /\.test\.\w+$/.test(each)))
            next.push({ path: each, from: path });
      };
      const unit = unitOf(path);
      if (unit !== undefined && !standIns) {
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
      const real = !standIns || !program || (from.endsWith(".sh") && !isTest(path));
      add(pure ? imports : real ? starts : [...imports, ...starts.filter((each) => !each.endsWith(".ts"))]);
    }
    return reached;
  }
  /** The files that at least one program, test or command names. Of any other file nobody knows who reads it. */
  function used(): Set<string> {
    const found = new Set<string>();
    // The test of this choice names paths as examples and reads none of them.
    for (const path of all.filter((each) => isCode(each) && each !== "scripts/ci-jobs.test.ts"))
      for (const each of named(textOf(path), dirname(path), /\.[mc]?[jt]s$/.test(path), "precise"))
        if (each !== path) found.add(each);
    // The test runner finds a snapshot by the name of its test.
    for (const path of all) if (path.endsWith(".snapshot") && files.has(path.slice(0, -9))) found.add(path);
    return found;
  }
  return { files, names, named, reach, used, unitOf, readsOutside };
}

/** The text of one job in ci.yml, without its comments. */
function job(ci: string, name: string): string {
  const text = ci.split(`\n  ${name}:\n`)[1]?.split(/\n {2}\w/)[0];
  if (text === undefined) throw new Error(`ci.yml has no job ${name}`);
  return text.replace(/^\s*#.*$/gm, "");
}

/** What the steps of a job name, but for what they only lint, with the scripts of the packages that they run. */
function rootsOf(text: string, { named }: ReturnType<typeof graph>): string[] {
  const roots = named(text.replace(/uses: .*|shellcheck .*|pnpm --filter \S+ run \S+/g, ""), ".");
  for (const [, name = "", script = ""] of text.matchAll(/pnpm --filter (\S+) run (\S+)/g)) {
    const [manifest] = named(`${name}/package.json`, ".").filter((path) => path.endsWith("/package.json"));
    const command = manifest && JSON.parse(readFileSync(manifest, "utf8")).scripts?.[script];
    if (!manifest || !command) throw new Error(`No script ${script} in ${name}`);
    roots.push(...named(command, dirname(manifest)));
  }
  return unique(roots);
}

type Subject = { proves: string; globs: string[] };
const host = "packages/features/session/src/activities/host/**";
const docker = "packages/connectors/container-docker/src/**";
const migrate = "apps/migrate/src/**";
const startup: Subject = {
  proves: "The launcher brings up a migrated factory.",
  globs: ["deploy/local/*.ts", "deploy/local/*.sh", "deploy/local/compose.yaml", migrate],
};
const recovery: Subject = {
  proves: "A project survives a crash, restore or update.",
  globs: [
    "additions",
    "addition-effects",
    "changes",
    "projects",
    "launch",
    "maintenance",
    "recovery",
    "update",
    "factory",
  ].map((file) => `deploy/local/${file}.ts`),
};
const subjects: Record<string, Subject> = {
  "factory-up": startup,
  "factory-up-tickets": startup,
  "runner-session": {
    proves: "The runner starts and recovers a session in its sandbox.",
    globs: [
      "apps/runner/src/**",
      host,
      docker,
      "images/sandbox-base/**",
      ...["runtime-claude", "runtime-codex", "runtime-agy", "workspace-clone", "artifacts-fs"].map(
        (name) => `packages/connectors/${name}/src/**`,
      ),
    ],
  },
  "first-ticket-helpers": {
    proves: "A session can delegate work and receive the answer.",
    globs: [
      "packages/features/messaging/src/**",
      "packages/features/session/src/workflows/**",
      "{apps,packages}/**/src/**/*{delegation,helper}*.ts",
    ],
  },
  "first-ticket": {
    proves: "Delivery resumes after the worker dies during shipping or joining.",
    globs: [
      "packages/features/ship/src/**",
      "packages/features/pipeline/src/workflows/**",
      "apps/worker/src/bindings/shipping*",
      "apps/worker/src/bindings/joining*",
      "packages/connectors/github/src/**",
    ],
  },
  beside: {
    proves: "A project can be added beside a running one.",
    globs: [
      ...recovery.globs,
      "packages/features/projects/src/**",
      "apps/api/src/bindings/project*",
      "apps/api/src/bindings/instance-projects.ts",
    ],
  },
  projects: recovery,
  "local-stack": {
    proves: "The stack starts and upgrades its database.",
    globs: ["deploy/local/**/!(*.ts)", "deploy/local/.env.example", migrate, "packages/platform-db/schema/**"],
  },
  "launcher-tests": {
    proves: "The launcher handles the owner's project requests.",
    globs: [
      "deploy/local/**",
      "deploy/local/.env.example",
      "apps/api/src/bindings/project-requests.ts",
      "packages/platform/own/src/**",
    ],
  },
  "container-runtime": {
    proves: "The Docker connector enforces the sandbox protections.",
    globs: ["images/**", "packages/connectors/container-docker/**", "packages/ports/src/container-runtime/**"],
  },
  images: {
    proves: "The sandbox runs the host, proxy and workspace tools, including the ports tests.",
    globs: [
      "images/**",
      host,
      "apps/proxy/src/**",
      "apps/runner/src/**",
      docker,
      "scripts/session-host.live.ts",
      "scripts/git-hooks.ts",
      "packages/ports/**",
    ],
  },
};

export function validateSubjects(globs = unique(Object.values(subjects).flatMap(({ globs }) => globs))) {
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", maxBuffer: 1e8 }).split("\0");
  for (const glob of globs)
    if (!files.some((file) => matchesGlob(file, glob))) throw new Error(`No tracked file matches ${glob}`);
}

/** Each job and entry with everything that it depends on, and what anything at all is known to use. */
type Dependencies = {
  jobs: { job: string; entry: Entry; files: Map<string, string> }[];
  used: Set<string>;
  proofs: string[];
  owned: string[];
};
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
  // The script also names shared helpers. Each proof belongs only to its listed parts.
  const shared = all
    .named(readFileSync(SHELL, "utf8").replace(/^\s*#.*$/gm, ""), ".")
    .filter((path) => !proofs.includes(path));
  for (const part of unique(parts.map(([name = ""]) => name))) {
    const own = parts.filter(([name]) => name === part).map(([, file = ""]) => file);
    found.push({ job: "isolation", entry: { part }, files: all.reach([...shared, ...own]) });
  }

  const start = rootsOf(job(ci, "live-path").replace(LIVE_SCRIPT, ""), all);
  const reached = new Map<string, Map<string, string>>();
  for (const entry of live) {
    const script = `scripts/${entry.test}.live.ts`;
    if (!all.files.has(script)) throw new Error(`${script} is missing`);
    const files = reached.get(script) ?? all.reach([...start, script]);
    reached.set(script, files);
    found.push({ job: "live-path", entry, files });
  }
  for (const name of ["images", "container-runtime", ...STAND_INS])
    found.push({ job: name, entry: {}, files: all.reach(rootsOf(job(ci, name), all), STAND_INS.includes(name)) });
  const owned = readFileSync(".github/CODEOWNERS", "utf8")
    .split("\n")
    .flatMap((line) => /^(?!#)(\S+)\s/.exec(line)?.[1]?.replace(/^\//, "") ?? []);
  read = { jobs: found, used: all.used(), proofs, owned };
  return read;
}

const isText = (path: string) => path.endsWith(".md");
const names = (file: string, path: string) => existsSync(file) && readFileSync(file, "utf8").includes(path);
/** A proof, or a helper of proofs. A shared helper starts many jobs, but it seldom changes. */
const proofFile = (path: string) =>
  /^(scripts|deploy\/local\/test|images\/test)\/|^packages\/testkit\/src\/leftovers\.ts$|\/tests\/|\/conformance(\.ts$|\/)/.test(
    path,
  );
/**
 * Code that is gone: an import of it fails the types, and the test runner finds tests by their names. Data and helpers of
 * a proof are read by path, so nothing shows any more who needs a deleted one.
 */
const deleted = (path: string) =>
  /^(apps|packages|deploy)\/.*\.ts$/.test(path) && (!proofFile(path) || path.endsWith(".test.ts")) && !existsSync(path);

/** A file that somebody must read, though nothing shows who. */
function isUnexplained(path: string): boolean {
  const { jobs, used } = dependencies();
  if (used.has(path)) return false;
  if (/^(apps|packages)\/.*\.(test|live|postgres|conformance|sandbox)\.ts$|^scripts\/[^/]+\.test\.ts$/.test(path))
    return false;
  if (/^images\/.*\.ts$/.test(path)) return false;
  if (/(^|\/)tests?\//.test(path)) return true;
  return !jobs.some(({ files }) => files.has(path));
}

export function wholeRun(event: string, changed: readonly string[]): string | undefined {
  if (!scoped(event)) return `a run for ${event}`;
  if (changed.length === 0) return "no changed file was found";
  for (const path of changed) {
    if (path === ".github/dependabot.yml") continue;
    if (
      globalChange(path) ||
      [SHELL, "scripts/isolation-reporter.ts", "packages/testkit/src/isolation-manifest.ts"].includes(path)
    )
      return path;
    if (isText(path) || deleted(path) || exported(path)) continue;
    if (!existsSync(path) || isUnexplained(path)) return `${path} (nothing shows who reads it)`;
  }
  return undefined;
}

const long = ["isolation", "live-path", "images", "container-runtime", ...STAND_INS];
export function select(event: string, changed: readonly string[], explain = true): Jobs {
  if (event === "proven") return Object.fromEntries(long.map((name) => [name, []]));
  const whole = wholeRun(event, changed);
  const { jobs: cases, owned, proofs } = dependencies();
  const jobs: Jobs = {};
  for (const { job: name, entry, files } of cases) {
    jobs[name] ??= [];
    const key = entry.part === "beside" ? "beside" : (entry.test ?? name);
    const subject = subjects[key];
    function reason(path: string) {
      if (path === ".github/dependabot.yml") return;
      if (proofs.includes(path)) return name === "isolation" && files.get(path) === "" ? path : undefined;
      // Only this job runs them. The launcher's tests leave them out by name.
      if (/^deploy\/local\/test\/jaeger(\.test\.mjs|-expiry\.yaml)$/.test(path))
        return name === "trace-storage" ? path : undefined;
      const from = files.get(path);
      // Many files can lead to a text. It counts if one of the job's proofs names it.
      if (isText(path))
        return files.has(path) && [...files.keys()].some((file) => proofFile(file) && names(file, path))
          ? path
          : undefined;
      if (from !== undefined && (proofFile(path) || name === "trace-storage")) return path;
      if (!/^deploy\/local\/test\/.*\.test\.\w+$/.test(path) && subject?.globs.some((glob) => matchesGlob(path, glob)))
        return `${path} — ${subject.proves}`;
      // The database holds what guards approvals, secrets, logins and merges, and a proof of that can depend on any
      // package. They are short, so all of them run for everything but texts and tests.
      if (name === "isolation" && packageOf(path) && !/\/tests\/|\.test\.\w+$/.test(path)) return path;
      if (
        entry["worker-dies"] === "during the join" &&
        (deleted(path) ||
          (!proofFile(path) &&
            (files.has(path) ||
              /^packages\/(contracts|platform-db)\//.test(path) ||
              owned.some((glob) => matchesGlob(path, glob)))))
      )
        return `${path} (representative)`;
      return;
    }
    let why = event === "draft" ? undefined : whole;
    for (const path of event === "draft" ? [] : changed) {
      if (why) break;
      why = reason(path);
    }
    if (explain)
      console.error(
        `${why === undefined ? "leaves out" : "runs"} ${[name, ...Object.values(entry)].join(" ")}${why === undefined ? "" : `: ${JSON.stringify(why)}`}`,
      );
    if (why !== undefined) jobs[name].push(entry);
  }
  return jobs;
}

type Needs = Record<string, { result: string; outputs: Record<string, string> }>;

/** A draft is a pull request that runs only the quick checks. Its ci-ok has another name, so it can't be merged. */
const scoped = (event: string) => ["pull_request", "draft", "merge_group"].includes(event);
export const packageOf = (path: string) => /^(?:apps|packages)\/[^/]+/.exec(path)?.[0];
/** Subpaths that each lead to one source file, and nothing else that Node allows. */
const isPlain = (exports: unknown): exports is Record<string, string> =>
  typeof exports === "object" &&
  exports !== null &&
  !Array.isArray(exports) &&
  Object.entries(exports).every(
    ([name, file]) => /^\.(\/[^*]+)?$/.test(name) && typeof file === "string" && /^\.\/[^*]+\.ts$/.test(file),
  );
/**
 * The newly exported files, when that is all that differs between a package's manifest and BASE. They stand for the
 * manifest then. A redirected or lost export can change what others get, so it isn't one. discover decides the same way.
 */
function exported(path: string): string[] | undefined {
  const { BASE: base } = process.env;
  if (!base || !/^(apps|packages)\/[^/]+\/package\.json$/.test(path) || !existsSync(path)) return;
  const { status, stdout } = spawnSync("git", ["show", `${base}:${path}`], { encoding: "utf8" });
  if (status !== 0) return;
  const { exports: before = {}, ...rest } = JSON.parse(stdout);
  const { exports: after = {}, ...now } = JSON.parse(readFileSync(path, "utf8"));
  if (!isDeepStrictEqual(rest, now) || !isPlain(before) || !isPlain(after)) return;
  const added = Object.keys(after).filter((name) => !Object.hasOwn(before, name));
  if (added.length === 0 || !isDeepStrictEqual({ ...after, ...before }, after)) return;
  return added.map((name) => join(dirname(path), after[name] ?? ""));
}
const globalChange = (path: string) =>
  path === "scripts/ci-jobs.ts" ||
  (/(^|\/)(package|tsconfig[\w.-]*)\.json$/.test(path) && !exported(path)) ||
  !/^(?:apps\/|packages\/|docs\/|deploy\/local\/|images\/|scripts\/|[^/]+\.md$|\.github\/dependabot\.yml$)/.test(path);

/** What breaks most and is slow to find in a queue: CI, the database, the launcher, the runner and the approvals. */
const RISKY =
  /^(\.github|scripts|images|deploy\/local|apps\/(migrate|runner)|packages\/(platform-db|testkit|domain\/policy|features\/(human-desk|broker|ship)))\/|^apps\/api\/src\/bindings\/approvals\.ts$/;
export const early = (changed: readonly string[]) => changed.some((path) => RISKY.test(path) && !path.endsWith(".md"));

/** Packages whose full scripts discover must request. */
function packagesOf(event: string, changed: readonly string[]): string[] {
  const all = !scoped(event) || changed.some(globalChange);
  const touched = new Set(changed.map(packageOf));
  if (touched.has("apps/viewer")) touched.add("apps/cli");
  return tracked()
    .filter((path) => /^(apps|packages)\/[^/]+\/package\.json$/.test(path))
    .map((path) => dirname(path))
    .filter((dir) => all || touched.has(dir));
}

/** Tests that need other packages in a way that their text doesn't show. */
const READERS = [
  // The worker runs nearly every workflow and activity together in one process.
  "apps/worker/tests/whole-path/whole-path.test.ts",
  // They start the contracts program, which puts the paths of the domains' machines together from parts.
  "packages/contracts/tests/cli.test.ts",
  "packages/contracts/tests/work-status.test.ts",
];
/**
 * The boundary tool can read the whole repository, and the job boundaries lets it do so in every pull request. These
 * tests give it folders that they make themselves. Outside their package they read only what follows. A new test isn't
 * here, so it runs for every change until somebody has looked at what it reads.
 */
const BOUNDARY_TESTS =
  /^packages\/tooling\/boundaries\/tests\/(apps|bundle|calls|cli|contracts|fixtures|imports|new|protected|registry)\.test\.ts$/;
const boundaryReads = new Set(["packages/contracts", "packages/platform-db/schema/tables.schema.json"]);
const crossPackage = new Map<string, Map<string, Reads>>();
export function readers(event: string, changed: readonly string[]): string[] {
  if (!scoped(event) || changed.some(globalChange)) return [];
  const tested = new Set(packagesOf(event, changed));
  const gone = changed.filter((path) => !existsSync(path));
  const key = gone.join("\0");
  let found = crossPackage.get(key);
  if (!found) {
    const lost = READERS.filter((path) => !existsSync(path));
    if (lost.length > 0) throw new Error(`These cross-package tests are gone: ${lost.join(", ")}`);
    const all = graph(gone);
    found = new Map();
    for (const path of tracked()) {
      // The CLI's own tests include this one. It starts the API from its files.
      if (!packageOf(path) || path.includes("/fixtures/")) continue;
      if (!path.endsWith(".test.ts") && path !== "apps/cli/tests/terminal.live.ts") continue;
      const reads = READERS.includes(path) ? "all" : BOUNDARY_TESTS.test(path) ? boundaryReads : all.readsOutside(path);
      if (reads === "all" || reads.size) found.set(path, reads);
    }
    crossPackage.set(key, found);
  }
  const touched = [...changed];
  for (const path of changed)
    for (let folder = dirname(path); folder !== "."; folder = dirname(folder)) touched.push(folder);
  return [...found]
    .filter(
      ([path, reads]) =>
        !tested.has(packageOf(path) ?? "") && (reads === "all" || touched.some((file) => reads.has(file))),
    )
    .map(([path]) => path)
    .sort();
}

/** Names as GitHub shows them, including individual matrix entries. */
export function affected(files: string[]) {
  const selected = select("pull_request", files, false);
  const names = new Set(
    Object.entries(selected).flatMap(([name, entries]) =>
      entries.map((entry) => (Object.keys(entry).length ? `${name} (${Object.values(entry).join(", ")})` : name)),
    ),
  );
  const full = packagesOf("pull_request", files);
  return (name: string) => {
    if (name === "audit")
      return files.some((path) =>
        [
          "pnpm-lock.yaml",
          "pnpm-workspace.yaml",
          "package.json",
          ".npmrc",
          ".nvmrc",
          ".github/actions/setup/action.yml",
          ".github/workflows/ci.yml",
        ].includes(path),
      );
    const match = /^package \(([^)]+)\) \/ /.exec(name);
    if (match) return full.some((dir) => dir.endsWith(`/${match[1]}`));
    if (name === "typecheck") return full.length > 0;
    if (name.startsWith("launcher-tests (")) return names.has("launcher-tests");
    return long.includes(name.split(" ")[0] ?? "") ? names.has(name) : true;
  };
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
  if (!isDeepStrictEqual(JSON.parse(prepare.outputs.readers || "null"), readers(event, changed)))
    return ["prepare did not ask for the cross-package tests that this change needs"];
  const packages: { dir: string; publishable?: boolean; scripts: string[]; testShards: string[] }[] | null = JSON.parse(
    prepare.outputs.packages || "null",
  );
  const proven = event === "proven";
  const full = packagesOf(event, changed).filter((folder) => {
    if (!proven) return true;
    const manifest = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
    return !manifest.private && manifest.scripts?.build;
  });
  if (proven && (!packages || packages.length !== full.length || prepare.outputs.packages !== prepare.outputs.releases))
    return ["the release packages do not match"];
  const left = full.filter((folder) => {
    const entry = packages?.find(({ dir }) => dir === folder);
    const { scripts = {}, ci } = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
    if (proven && !entry?.publishable) return true;
    const wanted = Object.keys(scripts);
    if (!wanted.every((script) => entry?.scripts?.includes(script))) return true;
    const count = ci?.testShards ?? 1;
    const shards = Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);
    return wanted.includes("test") && !isDeepStrictEqual(entry?.testShards, shards);
  });
  if (left.length > 0) return [`prepare left out ${left.join(", ")}`];
  const asked: Record<string, unknown[] | null | undefined> = { ...jobs, package: packages };
  const always = ["prepare", "audit", "lint", "typecheck", "boundaries", "security", "cross-package"];
  const chosen = ["package", ...long];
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

function changedFiles(event: string, file: string): string[] {
  if (!scoped(event)) return [];
  const text = readFileSync(file, "utf8");
  const changed = text.split("\0");
  if (changed.pop() !== "") throw new Error("The list of changed files is cut off");
  return unique([...changed, ...changed.flatMap((path) => exported(path) ?? [])]);
}

if (process.argv[1] === import.meta.filename) {
  const [command, event = "", list = ""] = process.argv.slice(2);
  if (command === "select") console.log(JSON.stringify(select(event, changedFiles(event, list))));
  else if (command === "readers") console.log(JSON.stringify(readers(event, changedFiles(event, list))));
  else if (command === "early") console.log(early(changedFiles(event, list)));
  else if (command === "gate") {
    const found = problems(JSON.parse(readFileSync(0, "utf8")), event, changedFiles(event, list));
    for (const problem of found) console.error(problem);
    if (found.length > 0) process.exitCode = 1;
    else console.log("PASSED");
  } else throw new Error("Expected select, readers, early or gate");
}
