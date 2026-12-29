import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AgyHost } from "@acharapakha/factory-connectors/runtime-agy";

export function runRecordedProgram(command: Parameters<AgyHost["launch"]>[0], input: string) {
  const options = { cwd: command.cwd, env: command.env, input };
  return promisify(execFile)(command.path, [...command.args], options);
}
