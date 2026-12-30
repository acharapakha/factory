import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  CommonPackDefaults,
  RoleDefinition,
  ToolCatalogueEntry,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { parse, stringify } from "yaml";
import { loadOwnWorkTypes } from "../src/index.ts";

describe("own work types", () => {
  let root: string | undefined;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  it("own work type files are checked independently against the shipped packs", async () => {
    const read = async (path: string) => parse(await readFile(new URL(path, import.meta.url), "utf8"));
    const base: WorkTypePackEntry = await read("../../../packs/pack-ticket/work-types/ticket-first.yaml");
    const common: CommonPackDefaults = await read("../../../packs/pack-core/defaults/common.yaml");
    const lead: RoleDefinition = await read("../../../packs/pack-core/roles/lead.yaml");
    const { tools }: { tools: ToolCatalogueEntry[] } = await read("../../../contracts/documents/mcp-catalogue.v1.json");
    const packs = { common, roles: [lead], catalogue: tools, workTypes: [base] };
    const runtimeCheck = () => undefined;
    root = await mkdtemp(join(tmpdir(), "own-work-types-"));
    expect((await loadOwnWorkTypes(root, packs, runtimeCheck)).entries).toStrictEqual([]);
    const folder = join(root, "work-types");
    await mkdir(folder);
    async function write(name: string, change?: (entry: WorkTypePackEntry) => void) {
      const entry = structuredClone(base);
      entry.definition.typeId = name;
      change?.(entry);
      await writeFile(join(folder, `${name}.yaml`), stringify(entry));
    }
    await write("docs");
    await write(base.definition.typeId);
    await write("no-end", (entry) => {
      entry.definition.terminationOutcomes.forEach((outcome) => {
        outcome.successful = false;
      });
    });
    await write("too-much", (entry) => {
      entry.definition.permittedEffectClasses.push("ungranted");
      entry.stageBindings[1]?.permittedEffectClasses.push("ungranted");
    });
    await write("no-gate", (entry) => {
      const ship = entry.stageBindings[1];
      if (!ship) expect.unreachable();
      ship.gates = [];
    });
    const reported: string[] = [];
    const { entries, refused } = await loadOwnWorkTypes(root, packs, runtimeCheck, (reason) => reported.push(reason));
    expect(reported.filter((reason) => !reason.includes("already ships"))).toStrictEqual([...refused.values()]);
    expect(entries.map(({ definition }) => definition.typeId)).toStrictEqual(["docs"]);
    expect(refused.has(base.definition.typeId)).toBe(false);
    expect(reported.filter((reason) => reason.includes("already ships"))).toHaveLength(1);
    expect(refused.get("no-end")).toBe(
      `Own work type "no-end" can't be used because the definition has an invalid stage graph.`,
    );
    expect(refused.get("too-much")).toMatch(/exceeds stage or role permissions/);
    expect(refused.get("no-gate")).toMatch(/merge policy/);
  });
});
