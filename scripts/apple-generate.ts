#!/usr/bin/env node
// Run node scripts/apple-generate.ts after changing the shared words or the HTTP contract.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { wireSwift } from "./apple-wire.ts";
import { wordCases, wordsSwift } from "./apple-words.ts";

const ROOT = join(import.meta.dirname, "..");
const KIT = "apps/apple/FactoryKit";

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

  check(`${KIT}/Sources/FactoryModel/generated/Words.swift`, wordsSwift());
  check(`${KIT}/Sources/FactoryAPI/generated/Wire.swift`, wireSwift(ROOT));
  check(`${KIT}/Tests/FactoryModelTests/generated/cases.json`, wordCases());
  return stale;
}

export const outOfDate = () => sync(false);

if (import.meta.main) sync(true);
