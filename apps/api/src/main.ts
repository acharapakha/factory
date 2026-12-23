import { StartError } from "./bindings/database.ts";
import { startHttp } from "./bindings/http.ts";
import { openItems } from "./bindings/items.ts";
import { clientAuth, operator, operatorError } from "./bindings/logins.ts";
import { startMcp } from "./bindings/mcp.ts";
import { startRunnerAnswers } from "./bindings/runner.ts";

async function listen() {
  const host = process.env.FACTORY_API_HOST ?? "127.0.0.1";
  const port = process.env.FACTORY_API_PORT ?? "8080";
  if (!host.trim() || !/^\d+$/.test(port) || Number(port) > 65535) throw new Error("Invalid HTTP address");

  const items = await openItems(process.env);
  const server = await startHttp({ host, port: Number(port), clientAuth }, items?.bindings ?? []);
  // Agents and the runner get an answer only once everything before works.
  const tools = await startMcp(process.env);
  const answers = await startRunnerAnswers(process.env);
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No TCP listener");
  const boundHost = address.family === "IPv6" ? `[${address.address}]` : address.address;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => items?.close().catch(() => {}));
    tools?.close().catch(() => {});
    answers?.close().catch(() => {});
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 500).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.stdout.write(`Listening on http://${boundHost}:${address.port}\n`);
}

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
  else await listen();
} catch (error) {
  const cause = error instanceof StartError ? ` ${error.message}` : "";
  process.stderr.write(args.length ? `${operatorError(error)}\n` : `API stopped.${cause}\n`);
  // Not by exit code alone: what was opened before the failure would keep the process alive.
  process.exit(1);
}
