import { StartError } from "./database.ts";
import type { incidentCommand } from "./incident.ts";
import { operator, operatorError } from "./logins.ts";
import { serve } from "./serve.ts";
import type { StepUpTerminal } from "./step-up.ts";

/** What the owner may be told about a failed start. Other errors can carry secrets or paths. */
function stopCause(error: unknown): string {
  if (error instanceof StartError) return ` ${error.message}`;
  if (!(error instanceof Error)) return "";
  const { code, syscall, port } = error as NodeJS.ErrnoException & { port?: number };
  return code === "EADDRINUSE" && syscall === "listen" ? ` Port ${port} is already in use.` : "";
}

export async function main(
  args: string[],
  env: NodeJS.ProcessEnv,
  io: NonNullable<Parameters<typeof serve>[2]> & { terminal?: StepUpTerminal } = {
    out: (text: string) => {
      process.stdout.write(text);
    },
    err: (text: string) => {
      process.stderr.write(text);
    },
    onSignal: (signal: "SIGINT" | "SIGTERM", stop: () => void) => {
      process.on(signal, stop);
    },
  },
  incidentOptions?: Parameters<typeof incidentCommand>[2],
) {
  try {
    if (args[0] === "project") {
      const { projectCommand, setupMessage, WorkOpen } = await import("./projects.ts");
      try {
        io.out(`${await projectCommand(args.slice(1), env)}\n`);
      } catch (error) {
        io.err(`${setupMessage(error)}\n`);
        return error instanceof WorkOpen ? 2 : 1;
      }
    } else if (args[0] === "incident") {
      const { incidentCommand } = await import("./incident.ts");
      await incidentCommand(args.slice(1), env, incidentOptions);
    } else if (args.length) {
      await operator(args, { env, write: io.out, ...(io.terminal && { terminal: io.terminal }) });
    } else {
      await serve(env, undefined, io);
    }
    return 0;
  } catch (error) {
    if (args[0] === "incident") io.err("Incident confirmation refused.\n");
    else io.err(args.length ? `${operatorError(error)}\n` : `API stopped.${stopCause(error)}\n`);
    return 1;
  }
}
