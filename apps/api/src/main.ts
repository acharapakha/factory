import { startHttp } from "./bindings/http.ts";

try {
  const host = process.env.FACTORY_API_HOST ?? "127.0.0.1";
  const port = process.env.FACTORY_API_PORT ?? "8080";
  if (!host.trim() || !/^\d+$/.test(port) || Number(port) > 65535) throw new Error("Invalid HTTP address");

  const server = await startHttp({ host, port: Number(port) }, []);
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No TCP listener");
  const boundHost = address.family === "IPv6" ? `[${address.address}]` : address.address;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server.close();
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 500).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.stdout.write(`Listening on http://${boundHost}:${address.port}\n`);
} catch {
  process.stderr.write("API stopped.\n");
  process.exitCode = 1;
}
