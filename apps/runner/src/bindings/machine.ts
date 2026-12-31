import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { endMarked, machineCommands, systemFolders } from "@acharapakha/factory-connectors/machine-seatbelt";
import type { SessionHostOptions } from "@acharapakha/factory-features/session/activities/host";

interface Settings {
  path: string;
  home: string;
  private: readonly string[];
  /** Files and folders that the owner names in the project file. */
  readable?: readonly string[];
  homebrew?: readonly string[];
  developer?: string;
}

const real = realpathSync.native;
const inside = (root: string, path: string) => root === "/" || path === root || path.startsWith(`${root}/`);
const overlaps = (a: string, b: string) => inside(a, b) || inside(b, a);
/** Homebrew without its `etc` and `var`, which hold service settings, keys, databases and logs. */
const homebrewParts = "bin sbin lib libexec include share opt Cellar Caskroom Frameworks".split(" ");

function existing(path: string) {
  try {
    if (isAbsolute(path)) return real(path);
  } catch {
    // What is not there gives no access.
  }
}

/** Where programs keep logins, in the user's home. Until the owner decides about logins, no name opens them. */
const logins = `.ssh .claude .claude.json .codex .gemini .factory .aws .azure .config .docker .gnupg .kube .netrc .npmrc
.pypirc .git-credentials .yarnrc.yml .cargo/credentials .cargo/credentials.toml .gem/credentials .m2/settings.xml
.gradle/gradle.properties .terraform.d Library/Keychains Library/Cookies`.split(/\s+/);

// Only a fixed list and what the owner names is readable. Guessing what else belongs to a tool opened secrets.
function grants(settings: Settings) {
  const home = real(settings.home);
  const own = settings.private.map((path) => existing(path) ?? path);
  const inSystem = own.find((path) => systemFolders.some((folder) => overlaps(folder, path)));
  if (inSystem) throw new Error(`${inSystem} lies where every command can read. Move the factory's folder.`);
  const blocked = [...own, ...logins.map((name) => existing(join(home, name)) ?? join(home, name))];
  const closed = (path: string) =>
    inside(path, home) || inside("/dev", path) || /["\\\r\n]/.test(path) || blocked.some((p) => overlaps(p, path));
  const prefixes = settings.homebrew ?? ["/opt/homebrew", "/usr/local"];
  // Settings and data of the owner's services. Only a path that names something inside them opens it.
  const secret = prefixes.flatMap((prefix) =>
    ["etc", "var"].map((folder) => existing(join(prefix, folder)) ?? join(prefix, folder)),
  );
  const homebrew = prefixes.flatMap((prefix) =>
    homebrewParts.flatMap((name) => {
      // A link could stand for any other folder.
      const part = join(prefix, name);
      return existing(part) === part && !closed(part) && !secret.some((p) => overlaps(p, part)) ? [part] : [];
    }),
  );
  const named = (settings.readable ?? []).map((entry) => {
    const asked = entry.startsWith("~/") ? join(home, entry.slice(2)) : entry;
    const path = existing(asked);
    // A hidden file in the home holds settings, often with a login, and no tool. No list names all of them.
    const hiddenFile = (file: string) => dirname(file) === home && basename(file).startsWith(".");
    const holdsSecret = !!path && secret.some((folder) => inside(path, folder));
    if (!path || closed(path) || holdsSecret || ([asked, path].some(hiddenFile) && statSync(path).isFile()))
      throw new Error(
        `environment.readable: ${entry} can't be opened to commands. Name an existing file or folder that holds no login and no Homebrew etc or var.`,
      );
    return path;
  });
  return { toolchains: [...new Set([...homebrew, ...named])], closed };
}

const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

// A tool in a closed folder would only be "not found". A stand-in of the same name says what to do instead.
function standIn(folderPath: string, from: string, home: string) {
  const parent = dirname(from);
  const install = /^s?bin$/.test(basename(from)) && parent !== home && dirname(parent) !== home ? parent : from;
  let names: string[];
  try {
    names = readdirSync(from);
  } catch {
    return;
  }
  for (const name of names) {
    const file = join(folderPath, name);
    const tool = statSync(join(from, name), { throwIfNoEntry: false });
    if (!/^[\w.+-]+$/.test(name) || !tool?.isFile() || !(tool.mode & 0o111) || existsSync(file)) continue;
    const more = install === from ? "" : ` If it also needs the rest of its install, name ${install}.`;
    const text = `${name} is in ${from}, which commands can't read. Name ${from} in environment.readable in the project file.${more}`;
    writeFileSync(file, `#!/bin/sh\necho ${quoted(text)} >&2\nexit 126\n`, { mode: 0o500 });
  }
}

// `/usr/bin/git` is a stub that looks for the developer tools and, in a sandbox without its cache, warns on standard
// error, which spoils what Git answers. A link to the real program in a folder before it avoids the stub.
function gitFolder(root: string, chosen?: string) {
  const developer = chosen ?? existing("/private/var/db/xcode_select_link") ?? "/Library/Developer/CommandLineTools";
  const git = existing(join(developer, "usr/bin/git"));
  if (!git) return;
  const links = folder(join(root, "git"));
  const link = join(links, "git");
  if (!existsSync(link)) symlinkSync(git, link);
  return links;
}

/** The command PATH: the readable entries of the runner's PATH in their order, then the stand-ins. */
function commandPath(settings: Settings, { toolchains, closed }: ReturnType<typeof grants>, missing: string) {
  const readable = [...systemFolders, ...toolchains];
  const entries: string[] = [];
  for (const entry of settings.path.split(delimiter)) {
    const path = existing(entry);
    if (!path || path.includes(delimiter) || !statSync(path).isDirectory()) continue;
    if (readable.some((p) => inside(p, path))) entries.push(path);
    // A login or factory folder is never suggested.
    else if (!closed(path)) standIn(missing, path, real(settings.home));
  }
  return [...entries, missing].join(delimiter);
}

function folder(path: string) {
  mkdirSync(path, { mode: 0o700, recursive: true });
  if (real(path) !== path) throw new Error("Machine folders must be real directories.");
  return path;
}

const createMarker = (path: string) => writeFileSync(path, "", { flag: "wx", mode: 0o600 });

async function ended<T>(items: readonly T[], stop: (item: T) => Promise<boolean>) {
  const results = await Promise.allSettled(items.map(async (item) => stop(item)));
  return results.every((result) => result.status === "fulfilled" && result.value === true);
}

type Machine = NonNullable<SessionHostOptions["machine"]>;
type Open = Parameters<Machine["open"]>[0] & { readonly testPorts?: boolean };
export type MachineHost = ReturnType<typeof machineHost>;

export function machineHost(settings: Settings, deps = { machineCommands, endMarked }) {
  const opened = new Map<string, ReturnType<typeof machineCommands>[]>();
  const granted = grants(settings);
  return {
    /** `testPorts` is off unless a kind of run asks: it also reaches the user's other programs on those ports. */
    async open({ workspace, skills, scratch, kept, env, proxyPort, testPorts = false }: Open) {
      const reader = kept === undefined ? undefined : { kept: join(real(dirname(kept)), basename(kept)) };
      if (reader && (!kept || !lstatSync(reader.kept).isDirectory()))
        throw new Error("Kept work must be a real directory.");
      const root = folder(join(real(scratch), "machine"));
      const home = folder(join(root, "home"));
      const cache = folder(join(root, "cache"));
      const temp = reader ? mkdtempSync(join(root, "reader-")) : folder(join(root, "temp"));
      const missing = folder(join(root, "missing"));
      const git = gitFolder(root, settings.developer);
      const entries = commandPath(settings, granted, missing).split(delimiter);
      const stub = entries.indexOf("/usr/bin");
      if (git && stub >= 0) entries.splice(stub, 0, git);
      const PATH = entries.join(delimiter);
      const toolchains = [...granted.toolchains, missing, ...(git ? [git] : [])];
      const id = randomUUID();
      const marker = join(root, `marker-${id}`);
      createMarker(marker);
      const runtime = deps.machineCommands({
        workspace: real(workspace),
        home,
        cache,
        temp,
        marker,
        toolchains,
        apple: false,
        testPorts,
        localPorts: !reader && proxyPort !== undefined ? [proxyPort] : [],
        ...(reader && { reader }),
        ...(statSync(skills, { throwIfNoEntry: false })?.isDirectory() && { skills: real(skills) }),
        env: {
          PATH,
          NODE_USE_ENV_PROXY: "1",
          GIT_CONFIG_COUNT: "1",
          GIT_CONFIG_KEY_0: "credential.helper",
          GIT_CONFIG_VALUE_0: "",
          ...env,
        },
      });
      opened.set(root, [...(opened.get(root) ?? []), runtime]);
      return { runtime, containerId: `machine-${id}` };
    },
    async end(scratch) {
      try {
        const info = lstatSync(join(scratch, "machine"), { throwIfNoEntry: false });
        if (!info) return true;
        if (!info.isDirectory()) return false;
        const root = join(real(scratch), "machine");
        const direct = await ended(opened.get(root) ?? [], (runtime) => runtime.endAll());
        const markers = readdirSync(root).flatMap((name) => (name.startsWith("marker-") ? [join(root, name)] : []));
        const marked = await ended(markers, (marker) => deps.endMarked(marker));
        if (!direct || !marked) return false;
        const removed: string[] = [];
        try {
          for (const marker of markers) {
            unlinkSync(marker);
            removed.push(marker);
          }
        } catch {
          // A retry needs the same paths even if removal failed partway through.
          for (const marker of removed) createMarker(marker);
          return false;
        }
        opened.delete(root);
        return true;
      } catch {
        return false;
      }
    },
  } satisfies Machine;
}
