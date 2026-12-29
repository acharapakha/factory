import { isAbsolute, relative, sep } from "node:path";
import { checkConnector } from "../../scripts/check-connector.ts";

type LockedProcess = {
  env: NodeJS.ProcessEnv;
  assertReadable(file: string): void;
};
type Load = (
  file: string,
  locked: LockedProcess,
) => { connector?: unknown; open?: unknown } | Promise<{ connector?: unknown; open?: unknown }>;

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
