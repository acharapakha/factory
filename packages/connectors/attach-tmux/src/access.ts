import { setTimeout as delay } from "node:timers/promises";
import type { ViewAuthority } from "@acharapakha/factory-ports/attach-view";
export const viewerArguments = (path: string) => ["-N", "-S", path, "attach-session", "-r", "-t", "view"];
export const settings = [
  ["set-option", "-s", "exit-empty", "on"],
  ["set-option", "-g", "mouse", "off"],
  ["set-option", "-s", "set-clipboard", "off"],
  ["set-option", "-g", "remain-on-exit", "off"],
  ["set-option", "-g", "prefix", "C-b"],
  ["set-option", "-g", "prefix2", "None"],
  ["unbind-key", "-a"],
  ["unbind-key", "-an"],
  ["bind-key", "-T", "prefix", "d", "detach-client"],
  [
    "set-option",
    "-g",
    "status-format[0]",
    "#{?#{||:#{m:tmux*,#{client_termname}},#{m:screen*,#{client_termname}}},Detach: Ctrl-B Ctrl-B d (default outer prefix),Detach: Ctrl-B d}",
  ],
].flatMap((command) => [";", ...command]);

export async function allowed<T, G>(
  authority: ViewAuthority<T, G>,
  grant: G,
  target: T,
  deadline: () => Promise<boolean> = () => delay(1000, false, { ref: false }),
) {
  try {
    return (await Promise.race([authority.check(grant, target), deadline()])) === true;
  } catch {
    return false;
  }
}

export function privateSocketMode(
  storage: { exposed?: boolean },
  mode: number,
  hasClients: boolean,
  chmod: (mode: number) => void,
): boolean {
  // Remove shared access, but never trust a socket again once it has been exposed.
  if (mode & 0o077) {
    storage.exposed = true;
    chmod(mode & 0o600);
  }
  if (storage.exposed) return false;
  // tmux may set owner execute on both attach and detach.
  if (hasClients && mode === 0o700) chmod(0o600);
  else if (mode !== 0o600) return false;
  return true;
}
