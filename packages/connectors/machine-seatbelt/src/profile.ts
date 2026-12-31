export interface MachineSpec {
  readonly workspace: string;
  readonly cache: string;
  readonly home: string;
  readonly temp: string;
  readonly toolchains: readonly string[];
  /** The run's skills, which a command may read but not change. */
  readonly skills?: string;
  readonly marker: string;
  /** The only TCP ports of this machine that a command may connect to: the proxy's and the project's own. */
  readonly localPorts: readonly number[];
  readonly apple: boolean;
  readonly env?: Readonly<Record<string, string>>;
}

export const inside = (root: string, path: string) => path === root || path.startsWith(`${root}/`);

function port(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error("Invalid port");
  return n;
}

// git and the other developer tools of macOS are stubs that load from the installed Xcode and first read there that its
// license was accepted, so both are always readable.
const system =
  "/usr /bin /sbin /System /Library/Developer /Library/Apple /private/etc /private/var/db /private/var/select /dev /Applications/Xcode.app /Library/Preferences/com.apple.dt.Xcode.plist";
const subpaths = (paths: readonly string[]) => paths.map((p) => `(subpath "${p}")`).join(" ");

export function machineProfile(spec: MachineSpec, appleFolders?: readonly [string, string]): string {
  const { workspace, cache, home, temp, marker, skills, apple } = spec;
  const writable = [workspace, cache, home, temp];
  const readable = [...system.split(" "), ...spec.toolchains, ...(skills ? [skills] : [])];
  if (apple) {
    if (!appleFolders?.every((p) => p.startsWith("/private/"))) throw new Error("Missing Apple folders");
    writable.push(...appleFolders);
    readable.push("/Library/Preferences");
  }
  for (const p of [...readable, ...writable, marker]) {
    if (!p.startsWith("/") || /["\\\r\n\0]|\/(?:\.{1,2})?(?:\/|$)/.test(p)) throw new Error("Invalid profile path");
  }
  if ([...readable, ...writable].some((p) => inside(p, marker))) throw new Error("Marker must be private");
  if (skills && writable.some((p) => inside(p, skills) || inside(skills, p)))
    throw new Error("Skills must be outside the writable folders");
  return `(version 1)(deny default)
(allow process-exec process-fork sysctl-read user-preference-read)
(allow process-info* (target same-sandbox))
(allow signal (target same-sandbox))
(allow file-read-metadata)
(allow file-read* (literal "/") ${subpaths([...readable, ...writable])})
(allow file-write* ${subpaths(writable)} (literal "/dev/null") (literal "/dev/tty") (subpath "/dev/fd"))
(allow file-ioctl (subpath "/dev"))
(allow ipc-posix-shm ipc-posix-sem)
(allow file-read-data (literal "${marker}"))
${
  apple
    ? `(allow mach-lookup
  (global-name "com.apple.FSEvents") (global-name "com.apple.lsd.mapdb")
  (global-name "com.apple.system.logger") (global-name "com.apple.system.notification_center")
  (global-name-prefix "com.apple.system.opendirectoryd") (global-name-prefix "com.apple.cfprefsd"))`
    : ""
}
(allow network-bind network-inbound (local tcp "localhost:*"))
${spec.localPorts.map((n) => `(allow network-outbound (remote tcp "localhost:${port(n)}"))`).join("\n")}`;
}
