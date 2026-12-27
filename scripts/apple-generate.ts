#!/usr/bin/env node
// Run node scripts/apple-generate.ts after changing the shared words or the HTTP contract.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { wireSwift } from "./apple-wire.ts";

const ROOT = join(import.meta.dirname, "..");
const KIT = "apps/apple/FactoryKit";

async function sync(write: boolean): Promise<string[]> {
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

  // The Apple generator imports the terminal and board. Load them only after their copies are current.
  if (!write && stale.length) return stale;
  const { wordCases, wordsSwift } = await import("./apple-words.ts");
  check(`${KIT}/Sources/FactoryModel/generated/Words.swift`, wordsSwift());
  check(`${KIT}/Sources/FactoryAPI/generated/Wire.swift`, wireSwift(ROOT));
  check(`${KIT}/Tests/FactoryModelTests/generated/cases.json`, wordCases());
  return stale;
}

export const outOfDate = () => sync(false);

if (import.meta.main) await sync(true);
