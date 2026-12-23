import { StartError } from "./bindings/database.ts";
import { operator, operatorError } from "./bindings/logins.ts";
import { serve } from "./bindings/serve.ts";

async function project(args: string[]) {
  // Loaded only here: the service and the login commands need neither the database nor Temporal.
  const { projectCommand, setupMessage } = await import("./bindings/projects.ts");
  try {
    process.stdout.write(`${await projectCommand(args)}\n`);
  } catch (error) {
    process.stderr.write(`${setupMessage(error)}\n`);
    process.exitCode = 1;
  }
}

const args = process.argv.slice(2);
try {
  if (args[0] === "project") await project(args.slice(1));
  else if (args.length) await operator(args);
  else await serve(process.env);
} catch (error) {
  const cause = error instanceof StartError ? ` ${error.message}` : "";
  process.stderr.write(args.length ? `${operatorError(error)}\n` : `API stopped.${cause}\n`);
  // Not by exit code alone: what was opened before the failure would keep the process alive.
  process.exit(1);
}
