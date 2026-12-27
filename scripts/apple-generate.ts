#!/usr/bin/env node
// What the apps for Mac and iPhone take over from the TypeScript code: `node scripts/apple-generate.ts` writes it, and
// `apple-generate.test.ts` fails when it is out of date.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wireSwift } from "./apple-wire.ts";
import { wordCases, wordsSwift } from "./apple-words.ts";

const ROOT = join(import.meta.dirname, "..");
const KIT = "apps/apple/FactoryKit";

const files = (): readonly (readonly [path: string, text: string])[] => [
  [`${KIT}/Sources/FactoryModel/generated/Words.swift`, wordsSwift()],
  [`${KIT}/Sources/FactoryAPI/generated/Wire.swift`, wireSwift(ROOT)],
  [`${KIT}/Tests/FactoryModelTests/generated/cases.json`, wordCases()],
];

/** The files that are not what the TypeScript code and the contract say now. */
export const outOfDate = (): string[] =>
  files().flatMap(([path, text]) => {
    try {
      return readFileSync(join(ROOT, path), "utf8") === text ? [] : [path];
    } catch {
      return [path];
    }
  });

if (import.meta.main) for (const [path, text] of files()) writeFileSync(join(ROOT, path), text);
