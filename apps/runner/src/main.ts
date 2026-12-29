import { startRunner } from "./bindings/runner.ts";

await startRunner(process.env, {
  report: (line) => process.stderr.write(`${line}\n`),
  ready: (line) => process.stdout.write(`${line}\n`),
  // An open session listener or a worker whose server is gone may keep the process alive.
  exit: (code) => process.exit(code),
});
