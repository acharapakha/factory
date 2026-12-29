import { checkCommand } from "../check.ts";
import { CONNECTORS, type Connector } from "../connectors.ts";
import { factoryCommand, type StartSystem } from "../factory.ts";
import { firstProject } from "../setup.ts";

const unavailable: Connector[] = [
  {
    id: "worker",
    name: "Claude",
    purpose: "works",
    worker: true,
    check: async () => ({ state: "signed_out", next: "Run claude login." }),
  },
  {
    id: "code",
    name: "GitHub",
    purpose: "code",
    check: async () => ({ state: "signed_out", next: "Run gh auth login." }),
    repositories: async () => [],
  },
  ...CONNECTORS.filter(({ id }) => id === "tickets-folder"),
];

export const offline: StartSystem = {
  run: async () => undefined,
  previousStart: async () => [],
  firstProject: (at, env, root, _connectors, system) =>
    firstProject(at, env, root, unavailable, {
      run: async () => undefined,
      terminal: false,
      say: system?.say ?? console.log,
    }),
};

export async function startCommand(args: string[], env: NodeJS.ProcessEnv, system = offline) {
  let stdout = "";
  let stderr = "";
  const output = {
    log: (...lines: unknown[]) => {
      stdout += `${lines.join(" ")}\n`;
    },
    error: (...lines: unknown[]) => {
      stderr += `${lines.join(" ")}\n`;
    },
  };
  const status =
    args[0] === "check"
      ? await checkCommand(args.slice(1), env, system, output.error)
      : await factoryCommand(args, env, { ...system, output });
  return { status, stderr, stdout };
}
