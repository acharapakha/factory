import { describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import { checkPack } from "../scripts/packs.ts";

const CONTRACTS = resolve(import.meta.dirname, "..");
const TICKET = resolve(CONTRACTS, "../packs/pack-ticket");

describe("pack ticket", () => {
  // Package-scoped tests use the same authoring gate as pack contributors.
  it("the shipped ticket pack passes check-pack", () => {
    expect(checkPack(CONTRACTS, TICKET, "authoring").findings).toEqual([]);
  });
});
