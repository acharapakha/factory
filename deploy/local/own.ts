// `factory.ts own secret <connector> <name>` stores a login for one of the user's own connectors.

import { lstatSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { fileSecretStore } from "../../packages/connectors/secrets-file/src/index.ts";
import { SECRET_NAME } from "../../packages/ports/src/secret-store/index.ts";

/** A secret's name, narrower than the store allows. It can't leave its folder. */
const NAME = /^[a-z0-9][a-z0-9-]{0,127}$/;

type Terminal<T> = T & { readonly isTTY?: boolean };

/** Asks for one line and shows none of it. Undefined if the user stops instead. */
async function askHidden(question: string, input: NodeJS.ReadableStream, output: NodeJS.WritableStream) {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input, output: silent, terminal: true, historySize: 0 });
  try {
    return await new Promise<string | undefined>((resolve) => {
      lines.once("line", resolve);
      lines.once("SIGINT", () => resolve(undefined));
      lines.once("close", () => resolve(undefined));
      // Only now: from here on the terminal shows nothing of what is typed or pasted.
      output.write(question);
    });
  } finally {
    lines.close();
    output.write("\n");
  }
}

export async function ownCommand(
  args: readonly string[],
  home: string,
  input: Terminal<NodeJS.ReadableStream> = process.stdin,
  output: Terminal<NodeJS.WritableStream> = process.stdout,
): Promise<string> {
  const [what, connector = "", name = ""] = args;
  // No message repeats what was given: somebody may have put the value there.
  if (what !== "secret" || args.length !== 3)
    throw new Error("Usage: factory.ts own secret <connector> <name>, and the value is asked for.");
  const folder = join(home, "own/connectors", connector);
  // The connector is one part of the secret's name, so it can't leave its folder either.
  if (
    connector.includes("/") ||
    !SECRET_NAME.test(connector) ||
    !lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()
  )
    throw new Error(`There is no own connector of this name in ${join(home, "own/connectors")}.`);
  if (!NAME.test(name))
    throw new Error("A secret's name has only small letters, digits and hyphens, and starts with no hyphen.");
  if (!input.isTTY || !output.isTTY)
    throw new Error("This command needs a terminal, so that the value can be typed without being shown.");
  const secret = `own/${connector}/${name}`;
  const value = await askHidden(`Value of ${secret} (not shown): `, input, output);
  if (value === undefined) throw new Error("Stopped, so nothing was stored.");
  if (!value) throw new Error("The value is empty, so nothing was stored.");
  const root = join(home, "secrets");
  const stored = await fileSecretStore({ root }).put(secret, value);
  if (!stored.ok) {
    const { error } = stored;
    const why = error.kind === "insecure" ? `${error.path} ${error.reason}` : "message" in error ? error.message : "";
    throw new Error(`The secret could not be stored in ${root}: ${error.kind} ${why}`);
  }
  return `Stored the secret ${secret}.`;
}
