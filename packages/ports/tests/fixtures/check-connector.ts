import { isAbsolute, relative, sep } from "node:path";
import { checkConnector } from "../../scripts/check-connector.ts";

type LockedProcess = {
  env: NodeJS.ProcessEnv;
  assertReadable(file: string): void;
  startProgram(): never;
};
type Load = (
  file: string,
  locked: LockedProcess,
) =>
  | { connector?: unknown; open?: unknown; provider?: unknown }
  | Promise<{ connector?: unknown; open?: unknown; provider?: unknown }>;

export async function check(
  kind: string,
  folder: string,
  load?: Load,
  caller: { flags?: readonly string[]; env?: NodeJS.ProcessEnv } = {},
) {
  let output = "";
  const writeError = (message: string) => {
    output += `${message}\n`;
  };
  const flags = caller.flags ?? [];
  const status = await checkConnector([kind, folder], {
    canStart: !flags.includes("--permission") || flags.includes("--allow-child-process"),
    writeError,
    run: async ({ args, env }) => {
      const readFlag = "--allow-fs-read=";
      const readable = args.filter((arg) => arg.startsWith(readFlag)).map((arg) => arg.slice(readFlag.length));
      const locked: LockedProcess = {
        env: flags.includes("--permission") && !args.includes("--permission") ? (caller.env ?? {}) : env,
        startProgram() {
          if (!args.includes("--permission") || args.includes("--allow-child-process"))
            throw new Error("The lock would have allowed starting a program");
          throw new Error("Starting a program is restricted");
        },
        assertReadable(file) {
          const allowed =
            args.includes("--permission") &&
            readable.some((root) => {
              const path = relative(root, file);
              return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
            });
          if (!allowed) throw new Error(`Reading ${file} is restricted`);
        },
      };
      return checkConnector(args.slice(-3), {
        writeError,
        ...(load === undefined
          ? {}
          : {
              load: async (file: string) => {
                locked.assertReadable(file);
                return load(file, locked);
              },
            }),
      });
    },
  });
  return { status, output };
}
