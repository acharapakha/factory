#!/usr/bin/env node
// Run node scripts/apple-generate.ts after changing the shared words.
// With the folder of a checkout of acharapakha/factory-apple it also writes what the Mac and iPhone apps take from here:
// words, types, cases and example answers, and the commit they are from.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { wireSwift } from "./apple-wire.ts";

const ROOT = join(import.meta.dirname, "..");

/** The shapes whose example answers the tests of the apps read. */
const EXAMPLES = [
  "commands/CommandReceipt",
  "human-desk/ApprovalMark",
  "human-desk/ApprovalView",
  "human-desk/DeskBody",
  "human-desk/DeskEvidence",
  "human-desk/DeskPage",
  "intake/TicketQueue",
  "intake/TicketText",
  "usage/SpendRollup",
  "work/WorkList",
  "work/WorkReview",
  "work/WorkStatus",
];

function sync(write: boolean): string[] {
  const stale: string[] = [];
  function check(path: string, text: string) {
    const file = join(ROOT, path);
    if (existsSync(file) && readFileSync(file, "utf8") === text) return;
    stale.push(path);
    if (write) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
  }
  const english = readFileSync(join(import.meta.dirname, "client-words/en.json"), "utf8");
  check("apps/cli/src/generated/en.json", english);
  check("apps/web/src/page/generated/en.json", english);
  check("apps/web/src/page/status-sentence.ts", readFileSync(join(ROOT, "apps/cli/src/status-sentence.ts"), "utf8"));
  return stale;
}

export const outOfDate = () => sync(false);

/** Writes the engine's part of the apps' repository in `folder`. */
export async function writeApps(folder: string): Promise<void> {
  // This imports the terminal and the board, so their copies have to be current by now.
  const { wordCases, wordsSwift } = await import("./apple-words.ts");
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  put("FactoryKit/Sources/FactoryModel/generated/Words.swift", wordsSwift());
  put("FactoryKit/Sources/FactoryAPI/generated/Wire.swift", wireSwift(ROOT));
  put("FactoryKit/Tests/FactoryModelTests/generated/cases.json", wordCases());
  put(
    "FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json",
    readFileSync(join(ROOT, "apps/web/tests/board-cases.json"), "utf8"),
  );
  rmSync(join(folder, "contract/examples"), { recursive: true, force: true });
  for (const shape of EXAMPLES)
    cpSync(join(ROOT, "packages/contracts/fixtures/valid", shape), join(folder, "contract/examples", shape), {
      recursive: true,
    });
  const commit = ["describe", "--always", "--dirty", "--abbrev=64", "--exclude=*"];
  put("contract/engine-commit", execFileSync("git", commit, { cwd: ROOT, encoding: "utf8" }));
}

if (import.meta.main) {
  const [folder, ...others] = process.argv.slice(2);
  if (others.length > 0) throw new Error("Usage: node scripts/apple-generate.ts [folder of factory-apple]");
  if (folder !== undefined && !existsSync(join(folder, "contract/engine-commit")))
    throw new Error(`${folder} is no checkout of acharapakha/factory-apple`);
  sync(true);
  if (folder !== undefined) await writeApps(folder);
}
