// Chooses which of the long jobs in ci.yml a change can affect, and checks at the end that exactly those ran.
//   node scripts/ci-jobs.ts select <event> <file>   prints the jobs as JSON
//   node scripts/ci-jobs.ts gate <event> <file>     reads the results of all jobs (`toJSON(needs)`), and prints PASSED
//                                                   only when they are right
//   node scripts/ci-jobs.ts early <event> <file>    prints whether the long jobs run before the merge queue, too
// Pull requests, drafts and merge groups need the changed paths, each ended by NUL. BASE names the commit they
// are compared with.
// A proven push needs the release packages and the required checks. Other pushes and dispatches run everything.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync as fileExists, readFileSync as readFile, statSync } from "node:fs";
import { dirname, join, matchesGlob, normalize } from "node:path";
import { isDeepStrictEqual } from "node:util";

const stackParts = ["nats", "upgrade"];

type Entry = Readonly<Record<string, string>>;
/** Selected suites and their matrix entries. Images and container runtime share a workflow job. */
export type Jobs = Record<string, Entry[]>;

/** These start stand-ins for the factory's programs, so a program that they only name isn't a part of them. */
const STAND_INS = ["local-stack", "trace-storage"];
const SHELL = "packages/platform-db/tests/postgres.sh";

const unique = <T>(all: Iterable<T>) => [...new Set(all)];
const isTest = (path: string) => /(^|\/)tests?\/|\.(test|postgres|conformance|sandbox)\.\w+$/.test(path);
const isCode = (path: string) => /\.(ts|mts|mjs|js|sh|py|ya?ml)$|(^|\/)Dockerfile$|\/[\w-]+$/.test(path);

const commands = {
  files: (includeUntracked: boolean) =>
    execFileSync(
      "git",
      ["ls-files", "-z", ...(includeUntracked ? ["--cached", "--others", "--exclude-standard"] : [])],
      { encoding: "utf8", maxBuffer: 1e8 },
    ).split("\0"),
  proofs: () => execFileSync("bash", [SHELL, "--files"], { encoding: "utf8" }).trim().split("\n"),
  before: (path: string) => {
    const { BASE: base } = process.env;
    if (!base) return;
    const { status, stdout } = spawnSync("git", ["show", `${base}:${path}`], { encoding: "utf8" });
    if (status === 0) return stdout;
  },
};

export function ciJobs(run: typeof commands = commands, locate: (path: string) => string = (path) => path) {
  const existsSync = (path: string) => fileExists(locate(path));
  const readFileSync = (path: string, encoding: "utf8") => readFile(locate(path), encoding);
  let paths: string[] | undefined;
  const tracked = () =>
    (paths ??= run
      .files(true)
      .filter((path) => path && existsSync(path) && statSync(locate(path), { throwIfNoEntry: false })?.isFile()));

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
    function named(text: string, folder: string, script = false, precise = false): string[] {
      const found: string[] = [];
      const owner = packageOf(folder);
      // A program that reads a folder doesn't start the tests and commands in it. A command does.
      const vague = (path: string) => precise && whole(path);
      const inside = (path: string) =>
        (vague(path) ? [] : below(path)).filter((each) => !script || !/\.(test\.\w+|sh)$/.test(each));
      // A pattern in a program is data for it, such as a rule about paths. In a command it stands for files.
      const patternless = script ? text.replace(/[\w./-]*\*[\w./*-]*/g, " ") : text;
      // What a variable holds can be a path, too.
      const known = `${patternless}\n${patternless.replace(/\$\{[^{}]*\}|\$\w+/g, "*")}`;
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
        for (const base of unique([".", folder])) {
          const plain = normalize(join(base, start)).replace(/\/$/, "");
          // The folder that a program works in, or one above it, says nothing about what it reads there.
          if (/^[./]*$/.test(normalize(start)) || plain.startsWith("..")) continue;
          if (files.has(plain)) found.push(plain);
          else if (path !== start) {
            const pattern = normalize(join(base, path)).replace(/\/$/, "/**");
            found.push(...inside(plain).filter((each) => matchesGlob(each, pattern)));
          } else if (plain.includes("/") && !holding.has(plain)) found.push(...inside(plain));
        }
      }
      return unique(found);
    }
    function textOf(path: string) {
      try {
        return readFileSync(path, "utf8")
          .split("\n")
          .filter((line) => !(/\.[mc]?[jt]s$/.test(path) ? /^\s*(\/\/|\/?\*)/ : /^\s*#/).test(line))
          .join("\n");
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return "";
        throw error;
      }
    }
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
        for (const each of named(textOf(path), dirname(path), /\.[mc]?[jt]s$/.test(path), true))
          if (each !== path) found.add(each);
      // The test runner finds a snapshot by the name of its test.
      for (const path of all) if (path.endsWith(".snapshot") && files.has(path.slice(0, -9))) found.add(path);
      return found;
    }
    return { named, reach, used };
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
  const subjects: Record<string, Subject> = {
    "local-stack": {
      proves: "The stack starts and upgrades its database.",
      globs: ["deploy/local/**/!(*.ts)", "deploy/local/.env.example", migrate, "packages/platform-db/schema/**"],
    },
    "container-runtime": {
      proves: "The Docker connector enforces the sandbox protections.",
      globs: ["images/**", "packages/connectors/container-docker/**", "packages/ports/src/container-runtime/**"],
    },
    images: {
      proves:
        "The sandbox runs the host, proxy and workspace tools, including the ports tests. The proxy runs on the host.",
      globs: [
        "images/**",
        host,
        "apps/proxy/src/**",
        "deploy/local/gate.ts",
        "deploy/local/supervisor.ts",
        "apps/runner/src/**",
        docker,
        "scripts/git-hooks.ts",
        "packages/ports/**",
      ],
    },
  };

  function validateSubjects(globs = unique(Object.values(subjects).flatMap(({ globs }) => globs))) {
    const files = run.files(false);
    for (const glob of globs)
      if (!files.some((file) => matchesGlob(file, glob))) throw new Error(`No tracked file matches ${glob}`);
  }

  /** Each job and entry with everything that it depends on, and what anything at all is known to use. */
  type Dependencies = {
    jobs: { job: string; entry: Entry; files: Map<string, string> }[];
    used: Set<string>;
    proofs: string[];
    featureProofs: string[];
    featureFiles: (proof: string) => Map<string, string>;
  };
  let read: Dependencies | undefined;
  function dependencies(): Dependencies {
    if (read) return read;
    const all = graph();
    const ci = readFileSync(".github/workflows/ci.yml", "utf8");
    const found: Dependencies["jobs"] = [];

    const parts = run.proofs().map((line) => {
      const [part = "", file = ""] = line.split(" ");
      return { part, file };
    });
    const proofs = parts.map(({ file }) => file);
    // The PostgreSQL runner lists each part and its proofs. Its shared helpers reach every part.
    const shared = all
      .named(readFileSync(SHELL, "utf8").replace(/^\s*#.*$/gm, ""), ".")
      .filter((path) => !proofs.includes(path));
    for (const part of unique(parts.map(({ part }) => part))) {
      const own = parts.filter((entry) => entry.part === part).map(({ file }) => file);
      found.push({ job: "isolation", entry: { part }, files: all.reach([...shared, ...own]) });
    }

    const imageSteps = job(ci, "images").split("\n");
    const runtimeStep = (line: string) => line.includes("pnpm --filter @acharapakha/factory-connectors run ");
    found.push(
      {
        job: "images",
        entry: {},
        files: all.reach(rootsOf(imageSteps.filter((line) => !runtimeStep(line)).join("\n"), all)),
      },
      {
        job: "container-runtime",
        entry: {},
        files: all.reach(rootsOf(imageSteps.filter(runtimeStep).join("\n"), all)),
      },
    );
    for (const name of STAND_INS) {
      const files = all.reach(rootsOf(job(ci, name), all), true);
      const entries = name === "local-stack" ? stackParts.map((part) => ({ part })) : [{}];
      for (const entry of entries) found.push({ job: name, entry, files });
    }
    const featureProofs = parts.filter(({ part }) => part === "features").map(({ file }) => file);
    const featureDependencies = new Map<string, Map<string, string>>();
    function featureFiles(proof: string) {
      let files = featureDependencies.get(proof);
      if (!files) {
        files = all.reach([...shared, proof]);
        featureDependencies.set(proof, files);
      }
      return files;
    }
    read = { jobs: found, used: all.used(), proofs, featureProofs, featureFiles };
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
    /^(apps|packages|deploy)\/.*\.ts$/.test(path) &&
    (!proofFile(path) || path.endsWith(".test.ts")) &&
    !existsSync(path);

  /** A file that somebody must read, though nothing shows who. */
  function isUnexplained(path: string): boolean {
    const { jobs, used } = dependencies();
    if (used.has(path)) return false;
    if (/^(apps|packages)\/.*\.(test|postgres|conformance|sandbox)\.ts$|^scripts\/[^/]+\.test\.ts$/.test(path))
      return false;
    if (/^images\/.*\.ts$/.test(path)) return false;
    if (/(^|\/)tests?\//.test(path)) return true;
    return !jobs.some(({ files }) => files.has(path));
  }

  function wholeRun(event: string, changed: readonly string[]): string | undefined {
    if (!scoped(event)) return `a run for ${event}`;
    if (changed.length === 0) return "no changed file was found";
    for (const path of changed) {
      if (path === ".github/dependabot.yml") continue;
      if (
        globalChange(path) ||
        [SHELL, "scripts/isolation-report.ts", "packages/testkit/src/isolation-manifest.ts"].includes(path)
      )
        return path;
      if (isText(path) || deleted(path) || exported(path)) continue;
      if (!existsSync(path) || isUnexplained(path)) return `${path} (nothing shows who reads it)`;
    }
    return undefined;
  }

  const long = ["isolation", "images", "container-runtime", ...STAND_INS];
  function select(event: string, changed: readonly string[], explain = true): Jobs {
    if (event === "proven") return Object.fromEntries(long.map((name) => [name, []]));
    const whole = wholeRun(event, changed);
    const { jobs: cases, proofs, featureProofs, featureFiles } = dependencies();
    const pullRequest = event === "pull_request" || event === "queued_pull_request";
    const jobs: Jobs = {};
    for (const { job: name, entry, files } of cases) {
      jobs[name] ??= [];
      const subject = subjects[name];
      function reason(path: string, filesForEntry = files) {
        if (path === ".github/dependabot.yml") return;
        if (proofs.includes(path)) return name === "isolation" && filesForEntry.get(path) === "" ? path : undefined;
        // Only this job runs them. The launcher's tests leave them out by name.
        if (/^deploy\/local\/test\/jaeger(\.test\.mjs|-expiry\.yaml)$/.test(path))
          return name === "trace-storage" ? path : undefined;
        const from = filesForEntry.get(path);
        // Many files can lead to a text. It counts if one of the job's proofs names it.
        if (isText(path))
          return filesForEntry.has(path) &&
            [...filesForEntry.keys()].some((file) => proofFile(file) && names(file, path))
            ? path
            : undefined;
        if (
          from !== undefined &&
          (proofFile(path) || name === "trace-storage" || (pullRequest && name === "isolation"))
        )
          return path;
        if (
          !/^deploy\/local\/test\/.*\.test\.\w+$/.test(path) &&
          subject?.globs.some((glob) => matchesGlob(path, glob))
        )
          return `${path} — ${subject.proves}`;
        // The queue keeps broad coverage of package changes. A deleted source has no edges in the current graph.
        if (
          name === "isolation" &&
          (!pullRequest || deleted(path)) &&
          packageOf(path) &&
          !/\/tests\/|\.test\.\w+$/.test(path)
        )
          return path;
        return;
      }
      const label = [name, ...Object.values(entry)].join(" ");
      if (event === "draft" || (event === "queued_pull_request" && name !== "isolation")) {
        if (explain)
          console.error(
            `leaves out ${label}: runs ${event === "draft" ? "once the pull request is ready" : "in the merge queue"} if affected`,
          );
        continue;
      }
      let why = whole;
      for (const path of changed) {
        if (why) break;
        why = reason(path);
      }
      if (explain)
        console.error(
          `${why === undefined ? "leaves out" : "runs"} ${label}${why === undefined ? "" : `: ${JSON.stringify(why)}`}`,
        );
      if (why === undefined) continue;
      if (pullRequest && whole === undefined && name === "isolation" && entry.part === "features") {
        const selected = featureProofs.filter((proof) =>
          changed.some((path) =>
            proofs.includes(path) ? path === proof : reason(path, featureFiles(proof)) !== undefined,
          ),
        );
        if (selected.length > 0) jobs[name].push({ ...entry, files: selected.join("\n") });
      } else {
        jobs[name].push(entry);
      }
    }
    return jobs;
  }

  type Needs = Record<string, { result: string; outputs: Record<string, string> }>;

  /** A draft is a pull request that runs only the quick checks. Its ci-ok has another name, so it can't be merged. */
  const scoped = (event: string) => ["pull_request", "queued_pull_request", "draft", "merge_group"].includes(event);
  const packageOf = (path: string) => /^(?:apps|packages)\/[^/]+/.exec(path)?.[0];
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
    if (!/^(apps|packages)\/[^/]+\/package\.json$/.test(path) || !existsSync(path)) return;
    const stdout = run.before(path);
    if (stdout === undefined) return;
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
    !/^(?:apps\/|packages\/|docs\/|deploy\/local\/|images\/|scripts\/|[^/]+\.md$|\.github\/dependabot\.yml$)/.test(
      path,
    );

  /** What breaks most and is slow to find in a queue: CI, the database, the launcher, the runner and the approvals. */
  const RISKY =
    /^(\.github|scripts|images|deploy\/local|apps\/(migrate|runner)|packages\/(platform-db|testkit|domain\/policy|features\/(human-desk|broker|ship)))\/|^apps\/api\/src\/bindings\/approvals\.ts$/;
  const early = (changed: readonly string[]) => changed.some((path) => RISKY.test(path) && !path.endsWith(".md"));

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

  /** Names as GitHub shows them, including individual matrix entries. */
  function affected(files: string[]) {
    const selectedNames = () => {
      const selected = select("merge_group", files, false);
      const names = new Set(
        Object.entries(selected).flatMap(([name, entries]) =>
          entries.map(({ part }) => (part === undefined ? name : `${name} (${part})`)),
        ),
      );
      return names;
    };
    let names: Set<string> | undefined;
    const full = () => packagesOf("pull_request", files);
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
      if (match) return full().some((dir) => dir.endsWith(`/${match[1]}`));
      if (name === "typecheck") return full().length > 0;
      if (!long.includes(name.split(" ")[0] ?? "")) return true;
      names ??= selectedNames();
      return names.has(name) || (name === "images" && names.has("container-runtime"));
    };
  }

  /**
   * What is wrong with a finished run. A job that was not asked for is skipped, and every other one succeeded. What
   * prepare asked for is worked out again here, since a list that lost an entry looks as good as a whole one.
   */
  function problems(needs: Needs, event: string, changed: readonly string[], explain = true): string[] {
    const { prepare } = needs;
    if (prepare?.result !== "success") return ["prepare did not succeed"];
    const jobs = select(event, changed, explain);
    if (!isDeepStrictEqual(JSON.parse(prepare.outputs.jobs || "{}"), jobs))
      return ["prepare did not ask for the jobs that this change needs"];
    const packages: { dir: string; publishable?: boolean; scripts: string[] }[] | null = JSON.parse(
      prepare.outputs.packages || "null",
    );
    const proven = event === "proven";
    const full = packagesOf(event, changed).filter((folder) => {
      const manifest = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
      return manifest.scripts?.build && (!proven || !manifest.private);
    });
    if (
      proven &&
      (!packages || packages.length !== full.length || prepare.outputs.packages !== prepare.outputs.releases)
    )
      return ["the release packages do not match"];
    if (!Array.isArray(packages) || packages.length !== full.length)
      return ["prepare did not ask for exactly the packages that must build"];
    const left = full.filter((folder) => {
      const entry = packages?.find(({ dir }) => dir === folder);
      const { scripts = {} } = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
      if (proven && !entry?.publishable) return true;
      const wanted = Object.keys(scripts);
      return !wanted.every((script) => entry?.scripts?.includes(script));
    });
    if (left.length > 0) return [`prepare left out ${left.join(", ")}`];
    const { images = [], "container-runtime": runtime = [], ...standalone } = jobs;
    const asked: Record<string, unknown[] | null | undefined> = {
      ...standalone,
      images: [...images, ...runtime],
      package: packages,
    };
    const always = ["prepare", "lint", "boundaries", "security", "test"];
    const chosen = ["package", ...long.filter((name) => name !== "container-runtime")];
    const missing = [...always, ...chosen]
      .filter((name) => !needs[name])
      .map((name) => `${name} is not a part of ci-ok`);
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

  return {
    affected,
    changedFiles,
    dependencies,
    early,
    graph,
    packageOf,
    problems,
    select,
    validateSubjects,
    wholeRun,
  };
}
export const {
  affected,
  changedFiles,
  dependencies,
  early,
  graph,
  packageOf,
  problems,
  select,
  validateSubjects,
  wholeRun,
} = ciJobs();

if (process.argv[1] === import.meta.filename) {
  const [command, event = "", list = ""] = process.argv.slice(2);
  if (command === "select") console.log(JSON.stringify(select(event, changedFiles(event, list))));
  else if (command === "early") console.log(early(changedFiles(event, list)));
  else if (command === "gate") {
    const found = problems(JSON.parse(readFile(0, "utf8")), event, changedFiles(event, list));
    for (const problem of found) console.error(problem);
    if (found.length > 0) process.exitCode = 1;
    else console.log("PASSED");
  } else throw new Error("Expected select, early or gate");
}
