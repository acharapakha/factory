import { join } from "node:path";

/**
 * Makes this start's login for the owner's terminal and writes it with the factory's address where the command line
 * looks when no variable names a factory. It has a name of its own: making `terminal` anew would end the login that
 * the owner exported under that name. The channel is named so that a login of another kind with this name is refused
 * and not replaced.
 */
export async function writeClientFile(
  home: string,
  url: string,
  login: (...args: string[]) => Promise<string>,
  write: (path: string, text: string) => void,
) {
  const token = await login("create", "factory-terminal", "--channel", "api");
  write(join(home, "client.json"), JSON.stringify({ url, token }));
}
