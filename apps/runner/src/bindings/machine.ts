import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { endMarked, machineCommands } from "@acharapakha/factory-connectors/machine-seatbelt";
import type { SessionHostOptions } from "@acharapakha/factory-features/session/activities/host";

interface Settings {
  path: string;
  home: string;
  private: readonly string[];
}

const real = realpathSync.native;
const inside = (root: string, path: string) => root === "/" || path === root || path.startsWith(`${root}/`);
const overlaps = (a: string, b: string) => inside(a, b) || inside(b, a);

function directory(path: string) {
  try {
    if (isAbsolute(path) && statSync(path).isDirectory()) return real(path);
  } catch {
    // An unavailable PATH entry gives no access.
  }
}

// What Homebrew, Node, JDK, Go and Python installs need beside `bin`.
const installParts = [
  ..."bin sbin lib libexec include share opt Cellar Caskroom Frameworks".split(" "),
  ..."conf jmods release src pkg go.env VERSION Resources Python".split(" "),
];

function toolInstall(parent: string) {
  if (!directory(join(parent, "lib")) && !directory(join(parent, "libexec"))) return false;
  try {
    return [".git", "package.json", ".env"].every((name) => !lstatSync(join(parent, name), { throwIfNoEntry: false }));
  } catch {
    return false;
  }
}

function tools(settings: Settings, root: string, reader: boolean) {
  const home = real(settings.home);
  const hidden = [".ssh", ".claude", ".codex", ".gemini", ".factory"].map((name) => join(home, name));
  const blocked = [...settings.private, ...hidden, root].map((path) => directory(path) ?? path);
  const usr = reader ? ["/usr/bin", "/usr/lib", "/usr/libexec", "/usr/share"] : ["/usr"];
  const system = ["/bin", "/sbin", "/System", ...usr];
  const toolchains = new Set<string>();
  function grant(path: string) {
    if (inside(path, home) || inside("/dev", path) || /["\\\r\n]/.test(path)) return false;
    if (blocked.some((p) => overlaps(p, path))) return false;
    if (!system.some((p) => inside(p, path))) toolchains.add(path);
    return true;
  }
  const entries: string[] = [];
  for (const entry of settings.path.split(delimiter)) {
    const path = directory(entry);
    if (!path || path.includes(delimiter) || (reader && path === "/usr")) continue;
    const parent = dirname(path);
    // A direct child of home can hold credentials alongside bin, as in ~/.cargo.
    const tree =
      /^s?bin$/.test(basename(path)) &&
      !["/", "/usr", home].includes(parent) &&
      dirname(parent) !== home &&
      (directory(join(parent, "var")) || toolInstall(parent));
    if (!grant(path)) continue;
    entries.push(path);
    if (!tree) continue;
    // The install itself can hold service settings, tokens, databases and logs, so only its tool parts open.
    const etc = directory(join(parent, "etc"));
    const closed = [etc, directory(join(parent, "var"))].filter((folder) => folder !== undefined);
    for (const name of installParts) {
      try {
        // A link could stand for any other folder, such as a project's `conf -> config`.
        const part = join(parent, name);
        if (real(part) === part && !closed.some((folder) => overlaps(folder, part))) grant(part);
      } catch {
        // This install has no such part.
      }
    }
    if (!etc) continue;
    try {
      for (const name of readdirSync(etc)) {
        if (name !== "ca-certificates" && !name.startsWith("openssl")) continue;
        const tls = join(etc, name);
        if (directory(tls) !== tls) continue;
        if (name === "ca-certificates") {
          grant(tls);
          continue;
        }
        // OpenSSL keeps private keys beside these public files.
        for (const part of ["certs", "cert.pem", "openssl.cnf"]) {
          const item = join(tls, part);
          const info = lstatSync(item, { throwIfNoEntry: false });
          if ((part === "certs" ? info?.isDirectory() : info?.isFile()) && real(item) === item) grant(item);
        }
      }
    } catch {
      // Tools still run without the certificates of this install.
    }
  }
  const java = directory("/Library/Java");
  if (java) grant(java);
  return { PATH: entries.join(delimiter), toolchains: [...toolchains] };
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

export function machineHost(
  settings: Settings,
  deps = { machineCommands, endMarked },
): NonNullable<SessionHostOptions["machine"]> {
  const opened = new Map<string, ReturnType<typeof machineCommands>[]>();
  return {
    async open({ workspace, skills, scratch, kept, env, proxyPort }) {
      const reader = kept === undefined ? undefined : { kept: join(real(dirname(kept)), basename(kept)) };
      if (reader && (!kept || !lstatSync(reader.kept).isDirectory()))
        throw new Error("Kept work must be a real directory.");
      const root = folder(join(real(scratch), "machine"));
      const home = folder(join(root, "home"));
      const cache = folder(join(root, "cache"));
      const temp = reader ? mkdtempSync(join(root, "reader-")) : folder(join(root, "temp"));
      const { PATH, toolchains } = tools(settings, root, reader !== undefined);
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
  };
}
