// Item 2: does the workflow bundler reject pg, directly and transitively?
import { bundleWorkflowCode, DefaultLogger } from "@temporalio/worker";

const logger = new DefaultLogger("ERROR");
// The builtins pg pulls in (from the first run's error). Used only to show the guard can be switched off.
const pgBuiltins = ["events", "net", "util/types", "dns", "crypto", "tls", "fs", "path", "stream", "string_decoder"];

const cases: Array<[string, string[]]> = [
  ["clean.ts", []],
  ["type-only.ts", []],
  ["direct.ts", []],
  ["transitive.ts", []],
  ["transitive.ts", pgBuiltins],
];
for (const [file, ignoreModules] of cases) {
  const label = ignoreModules.length ? `${file} with ignoreModules=[pg's builtins]` : file;
  const workflowsPath = new URL(`./${file}`, import.meta.url).pathname;
  const started = performance.now();
  try {
    const { code } = await bundleWorkflowCode({ workflowsPath, logger, ignoreModules });
    const pgInBundle = /node_modules\/\.pnpm\/pg@/.test(code);
    console.log(
      `${label}: BUNDLED (${code.length} bytes, pg in bundle: ${pgInBundle}), ${Math.round(performance.now() - started)} ms`,
    );
  } catch (e) {
    const err = e as Error;
    console.log(`${label}: REJECTED ${err.name}, ${Math.round(performance.now() - started)} ms\n${err.message}\n---`);
  }
}
