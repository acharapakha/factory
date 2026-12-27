import { cleanUp } from "./bindings/clean-up.ts";
import { parseEngineSettings, parseHostId, parseHosts, parseRunnerConfig, runRunner } from "./bindings/runner.ts";
import { NoAgent } from "./bindings/session.ts";

const [command, ...served] = process.argv.slice(2);
const report = (line: string) => process.stderr.write(`${line}\n`);
if (command === "clean-up") {
  try {
    const hostId = parseHostId(process.env);
    await cleanUp(parseEngineSettings(process.env), hostId, served, report);
    process.exit(0);
  } catch (error) {
    report(`Clean-up stopped: ${error instanceof Error ? error.message : String(error)}.`);
    process.exit(1);
  }
}
try {
  const config = parseRunnerConfig(process.env);
  const settings = parseHosts(process.env, config);
  await runRunner(config, settings, report, (line) => process.stdout.write(`${line}\n`));
} catch (error) {
  process.stderr.write(`Runner stopped: ${error instanceof Error ? error.message : String(error)}\n`);
  // Not by exit code alone: a session's listener, or a worker whose server is gone, would keep the process alive.
  process.exit(error instanceof NoAgent ? 75 : 1);
}
