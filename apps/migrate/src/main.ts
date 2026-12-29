import { migrate } from "./bindings/migration.ts";

const result = await migrate(process.argv.slice(2), process.env);
if (result.output) process.stdout.write(`${result.output}\n`);
if (result.error) process.stderr.write(`${result.error}\n`);
if (result.failed) process.exitCode = 1;
