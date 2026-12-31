export interface MachineSpec {
  readonly workspace: string;
  readonly cache: string;
  readonly home: string;
  readonly temp: string;
  readonly toolchains: readonly string[];
  /** The run's skills, which a command may read but not change. */
  readonly skills?: string;
  readonly marker: string;
  readonly reader?: { readonly kept?: string };
  /** The only TCP ports of this machine that a command may connect to: the proxy's and the project's own. */
  readonly localPorts: readonly number[];
  /**
   * Lets the run's own test servers listen and be reached, by opening the system's whole range for port 0. Every other
   * program that listens there can be reached too.
   */
  readonly testPorts?: boolean;
  readonly apple: boolean;
  readonly env?: Readonly<Record<string, string>>;
}

export const inside = (root: string, path: string) => path === root || path.startsWith(`${root}/`);

function port(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error("Invalid port");
  return n;
}

// git and the other developer tools of macOS are stubs that load from the installed Xcode and first read there that its
// license was accepted, so both are always readable. `/usr/local` is left out: people and installers put anything there.
export const systemFolders = [
  "/usr/bin",
  "/usr/sbin",
  "/usr/lib",
  "/usr/libexec",
  "/usr/share",
  "/bin",
  "/sbin",
  "/System",
  "/Library/Developer",
  "/Library/Apple",
  "/private/etc",
  "/private/var/db",
  "/private/var/select",
  "/Applications/Xcode.app",
  "/Library/Preferences/com.apple.dt.Xcode.plist",
];
// Seatbelt has no port ranges and its deny rules for ports leak, so every port is allowed by name. A port that the
// system chooses lies here; whoever starts a run keeps the factory's own ports below it. Compiling takes some seconds.
const testPortRules = `(define (open-port p)
  (if (<= p 65535) (begin (allow network-outbound (remote tcp (string-append "localhost:" (number->string p))))
    (open-port (+ p 1)))))
(open-port 49152)`;
const listenRule = '(allow network-bind network-inbound (local tcp "localhost:*"))';
const subpaths = (paths: readonly string[]) => paths.map((p) => `(subpath "${p}")`).join(" ");
const pnpmLocks =
  "^/private/tmp/pnpm-(dir-locks|modules-swaps|store-operation-locks|verify-deps-install-locks)-[0-9]+(/|$)";
const lockFolder = new RegExp(pnpmLocks);

export function machineProfile(spec: MachineSpec, appleFolders?: readonly [string, string]): string {
  const { workspace, cache, home, temp, marker, skills, apple, reader } = spec;
  const folders = [workspace, cache, home];
  const writable = reader ? [temp] : [...folders, temp];
  const readable = [...systemFolders, ...(reader ? [] : ["/dev"]), ...spec.toolchains];
  if (skills) readable.push(skills);
  if (reader) {
    if (spec.localPorts.length) throw new Error("A reader cannot have local ports");
    if (reader.kept !== undefined) folders.push(reader.kept);
    readable.push(...folders);
  } else if (apple) {
    if (!appleFolders?.every((p) => p.startsWith("/private/"))) throw new Error("Missing Apple folders");
    writable.push(...appleFolders);
  }
  if (apple) readable.push("/Library/Preferences");
  for (const p of [...readable, ...writable, marker]) {
    if (reader && inside("/dev", p)) throw new Error("Reader paths must be outside /dev");
    if (!p.startsWith("/") || /["\\\r\n\0]|\/(?:\.{1,2})?(?:\/|$)/.test(p)) throw new Error("Invalid profile path");
  }
  if ((!reader && lockFolder.test(marker)) || [...readable, ...writable].some((p) => inside(p, marker)))
    throw new Error("Marker must be private");
  if (skills && ((!reader && lockFolder.test(skills)) || writable.some((p) => inside(p, skills) || inside(skills, p))))
    throw new Error("Skills must be outside the writable folders");
  if (reader && folders.some((p) => inside(temp, p) || inside(p, temp)))
    throw new Error("Reader temp must be separate from read-only folders");
  const markerRule = `(allow file-read-data (literal "${marker}"))`;
  // fcntl commands 80 and 110 can change files through read-only descriptors even under deny default.
  // KERN_PROCARGS2 needs both denials. The same-sandbox exception must come last.
  const profile = `(version 1)(deny default)
(allow process-exec process-fork sysctl-read user-preference-read)
(deny sysctl-read (sysctl-name-prefix "kern.procargs"))
(deny process-info*)
(allow process-info* (target same-sandbox))
(allow signal (target same-sandbox))
(allow file-read-metadata)
(allow file-read* (literal "/") ${subpaths([...readable, ...writable])})
(allow file-write* ${subpaths(writable)} (literal "/dev/null") (literal "/dev/tty") (subpath "/dev/fd"))
(deny system-fcntl (fcntl-command 80 110))`;
  if (reader) {
    return `${profile}
(allow file-read* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/random") (literal "/dev/urandom") (subpath "/dev/fd"))
${markerRule}${spec.testPorts ? `\n${listenRule}\n${testPortRules}` : ""}`;
  }
  return `${profile}
(allow file-read* file-write* (regex #"${pnpmLocks}"))
(deny file-write-unlink (regex #"${pnpmLocks}"))
(deny file-write-create (require-all (regex #"${pnpmLocks}") (vnode-type SYMLINK)))
${[...folders, temp].map((p) => `(deny file-write-unlink (literal "${p}"))`).join("\n")}
(allow file-ioctl (subpath "/dev"))
(allow ipc-posix-shm ipc-posix-sem)
${markerRule}
${
  apple
    ? `(allow mach-lookup
  (global-name "com.apple.FSEvents") (global-name "com.apple.lsd.mapdb")
  (global-name "com.apple.system.logger") (global-name "com.apple.system.notification_center")
  (global-name-prefix "com.apple.system.opendirectoryd") (global-name-prefix "com.apple.cfprefsd"))`
    : ""
}
${listenRule}
${spec.testPorts ? testPortRules : ""}
${spec.localPorts.map((n) => `(allow network-outbound (remote tcp "localhost:${port(n)}"))`).join("\n")}`;
}
