#!/usr/bin/env node
// Run node scripts/apple-generate.ts <folder> with a checkout of acharapakha/factory-apple. It writes what the Mac and
// iPhone apps take from here: words, types, cases and example answers, and the commit they are from.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { wireSwift } from "./apple-wire.ts";
import { wordCases, wordsSwift } from "./apple-words.ts";

const ROOT = join(import.meta.dirname, "..");

/** The shapes whose example answers the tests of the apps read. */
const EXAMPLES = [
  "commands/CommandReceipt",
  "human-desk/ApprovalMark",
  "human-desk/ApprovalView",
  "human-desk/DeskBody",
  "human-desk/DeskEvidence",
  "human-desk/DeskPage",
  "human-desk/WriterConversation",
  "intake/TicketQueue",
  "intake/TicketText",
  "projects/InstanceProjects",
  "projects/RequestProjectResult",
  "usage/SpendRollup",
  "work/WorkList",
  "work/WorkReview",
  "work/WorkStatus",
];

/** Writes the engine's part of the apps' repository in `folder`. */
export function writeApps(folder: string): void {
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  put("FactoryKit/Sources/FactoryModel/generated/Words.swift", wordsSwift());
  put("FactoryKit/Sources/FactoryAPI/generated/Wire.swift", wireSwift(ROOT));
  put("FactoryKit/Tests/FactoryModelTests/generated/cases.json", wordCases());
  put(
    "FactoryKit/Tests/FactoryBoardTests/Fixtures/board-cases.json",
    readFileSync(join(ROOT, "packages/contracts/fixtures/clients/board-cases.json"), "utf8"),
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
  if (folder === undefined || others.length > 0)
    throw new Error("Usage: node scripts/apple-generate.ts <folder of factory-apple>");
  if (!existsSync(join(folder, "contract/engine-commit")))
    throw new Error(`${folder} is no checkout of acharapakha/factory-apple`);
  writeApps(folder);
}
