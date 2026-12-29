import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  CommonPackDefaults,
  RoleDefinition,
  ToolCatalogueEntry,
  WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { parse, stringify } from "yaml";
import { loadOwnWorkTypes } from "../src/index.ts";

test("own work type files are checked independently against the shipped packs", async (t) => {
  const read = async (path: string) => parse(await readFile(new URL(path, import.meta.url), "utf8"));
  const base: WorkTypePackEntry = await read("../../../packs/pack-ticket/work-types/ticket-first.yaml");
  const common: CommonPackDefaults = await read("../../../packs/pack-core/defaults/common.yaml");
  const lead: RoleDefinition = await read("../../../packs/pack-core/roles/lead.yaml");
  const { tools }: { tools: ToolCatalogueEntry[] } = await read("../../../contracts/documents/mcp-catalogue.v1.json");
  const packs = { common, roles: [lead], catalogue: tools, workTypes: [base] };
  const runtimeCheck = () => undefined;
  const root = await mkdtemp(join(tmpdir(), "own-work-types-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.deepEqual((await loadOwnWorkTypes(root, packs, runtimeCheck)).entries, []);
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
    assert(ship);
    ship.gates = [];
  });
  const reported: string[] = [];
  const { entries, refused } = await loadOwnWorkTypes(root, packs, runtimeCheck, (reason) => reported.push(reason));
  assert.deepEqual(
    reported.filter((reason) => !reason.includes("already ships")),
    [...refused.values()],
  );
  assert.deepEqual(
    entries.map(({ definition }) => definition.typeId),
    ["docs"],
  );
  assert.ok(!refused.has(base.definition.typeId));
  assert.equal(reported.filter((reason) => reason.includes("already ships")).length, 1);
  assert.equal(
    refused.get("no-end"),
    `Own work type "no-end" can't be used because the definition has an invalid stage graph.`,
  );
  assert.match(refused.get("too-much") ?? "", /exceeds stage or role permissions/);
  assert.match(refused.get("no-gate") ?? "", /merge policy/);
});
