import { StartError } from "./bindings/database.ts";
import { operator, operatorError } from "./bindings/logins.ts";
import { serve } from "./bindings/serve.ts";

async function project(args: string[]) {
  // Loaded only here: the service and the login commands need neither the database nor Temporal.
  const { projectCommand, setupMessage, WorkOpen } = await import("./bindings/projects.ts");
  try {
    process.stdout.write(`${await projectCommand(args)}\n`);
  } catch (error) {
    process.stderr.write(`${setupMessage(error)}\n`);
    process.exitCode = error instanceof WorkOpen ? 2 : 1;
  }
}

/** What the owner may be told about a failed start. Other errors can carry secrets or paths. */
function stopCause(error: unknown): string {
  if (error instanceof StartError) return ` ${error.message}`;
  if (!(error instanceof Error)) return "";
  const { code, syscall, port } = error as NodeJS.ErrnoException & { port?: number };
  return code === "EADDRINUSE" && syscall === "listen" ? ` Port ${port} is already in use.` : "";
}

const args = process.argv.slice(2);
try {
  if (args[0] === "project") await project(args.slice(1));
  else if (args[0] === "incident") {
    const { incidentCommand } = await import("./bindings/incident.ts");
    await incidentCommand(args.slice(1), process.env);
  } else if (args.length) await operator(args);
  else await serve(process.env);
} catch (error) {
  if (args[0] === "incident") process.stderr.write("Incident confirmation refused.\n");
  else process.stderr.write(args.length ? `${operatorError(error)}\n` : `API stopped.${stopCause(error)}\n`);
  // Not by exit code alone: what was opened before the failure would keep the process alive.
  process.exit(1);
}
