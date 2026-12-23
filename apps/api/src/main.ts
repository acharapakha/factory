import { startHttp } from "./bindings/http.ts";
import { clientAuth, operator, operatorError } from "./bindings/logins.ts";
import { startMcp } from "./bindings/mcp.ts";
import { startRunnerAnswers } from "./bindings/runner.ts";

async function listen() {
  const host = process.env.FACTORY_API_HOST ?? "127.0.0.1";
  const port = process.env.FACTORY_API_PORT ?? "8080";
  if (!host.trim() || !/^\d+$/.test(port) || Number(port) > 65535) throw new Error("Invalid HTTP address");

  const tools = await startMcp(process.env);
  const answers = await startRunnerAnswers(process.env);
  const server = await startHttp({ host, port: Number(port), clientAuth }, []);
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No TCP listener");
  const boundHost = address.family === "IPv6" ? `[${address.address}]` : address.address;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close();
    tools?.close().catch(() => {});
    answers?.close().catch(() => {});
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 500).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.stdout.write(`Listening on http://${boundHost}:${address.port}\n`);
}

const args = process.argv.slice(2);
try {
  if (args.length) await operator(args);
  else await listen();
} catch (error) {
  process.stderr.write(args.length ? `${operatorError(error)}\n` : "API stopped.\n");
  process.exitCode = 1;
}
