import { main } from "./bindings/start.ts";

if (import.meta.main) {
  const args = process.argv.slice(2);
  const status = await main(args, process.env);
  if (status === 1 && args[0] !== "project") process.exit(1);
  process.exitCode = status;
}
