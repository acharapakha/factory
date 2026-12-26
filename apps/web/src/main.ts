#!/usr/bin/env node
import { pageFiles } from "./page-files.ts";
import { queueRead } from "./queue-read.ts";
import { boardReads } from "./reads.ts";
import { addressOf, type PageFile, serveBoard } from "./server.ts";
import { sessions } from "./sessions.ts";

export { pageFiles };

/** A little less than the page's own pause, so that each of its questions gets a new answer. */
const KEEP_MS = 4_000;

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

/** A page that can't be built must not keep the factory from starting. */
async function page(): Promise<Map<string, PageFile>> {
  try {
    return await pageFiles();
  } catch (error) {
    console.error(`The page can't be built: ${error instanceof Error ? error.message : String(error)}`);
    const text =
      "The page of the board can't be built. Run pnpm install in the repository and start the factory again.";
    return new Map([["/", { type: "text/plain; charset=utf-8", bytes: Buffer.from(text) }]]);
  }
}

const usage = `Usage: factory-web        serves the board
       factory-web code   prints a new one-time code to sign in`;

async function main([command, ...rest]: string[]): Promise<void> {
  if (command === "--help") return console.log(usage);
  if (rest.length > 0 || (command !== undefined && command !== "code")) throw new Error(usage);
  const port = Number(setting("FACTORY_BOARD_PORT"));
  const known = sessions(setting("FACTORY_BOARD_ROOT"));
  if (command === "code") {
    console.log(`Open ${addressOf(port)} and enter this code: ${known.newCode()}`);
    return console.log("It works once and for five minutes.");
  }
  const login = {
    baseUrl: setting("FACTORY_API_URL"),
    token: setting("FACTORY_TOKEN"),
    projectId: setting("FACTORY_PROJECT"),
  };
  const reads = { ...boardReads(login, KEEP_MS), queue: queueRead(login) };
  const stop = await serveBoard({ port, files: await page(), sessions: known, reads });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => void stop());
  console.log(`Board ready: ${addressOf(port)}`);
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
