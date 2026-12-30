import { readFile } from "node:fs/promises";
import {
  checkRules,
  validateCommonPackDefaults,
  validatePackManifest,
  validatePolicyPreset,
  validateRoleDefinition,
  validateToolCatalogueEntry,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import { parse } from "yaml";

/** A shipped file is missing or invalid. The text names no file. */
export class DamagedPacks extends Error {
  constructor() {
    super("The factory's own files are damaged.");
    this.name = "DamagedPacks";
  }
}

const isCatalogue = (value: unknown): value is { tools: unknown[] } =>
  typeof value === "object" && value !== null && "tools" in value && Array.isArray(value.tools);

/** Everything the shipped packs hold. The same files give the same digests to every caller. */
export async function loadPacks(root = new URL("../../../../", import.meta.url)) {
  const read = (path: string) =>
    readFile(new URL(path, root)).catch(() => {
      throw new DamagedPacks();
    });
  async function shipped<T>(path: string, valid: (value: unknown) => value is T): Promise<T> {
    const text = (await read(path)).toString();
    let value: unknown;
    try {
      value = parse(text);
    } catch {
      throw new DamagedPacks();
    }
    if (!valid(value) || checkRules(value).length) throw new DamagedPacks();
    return value;
  }
  const load = async (id: string) => {
    const folder = `packages/packs/pack-${id}/`;
    const manifest = await shipped(`${folder}pack.yaml`, validatePackManifest);
    const { packId, version, contents } = manifest;
    if (packId !== id) throw new DamagedPacks();
    const all = <T>(paths: string[] | undefined, valid: (value: unknown) => value is T) =>
      Promise.all((paths ?? []).map((path) => shipped(`${folder}${path}`, valid)));
    const files = ["pack.yaml", ...Object.values(contents).flat()].sort();
    const digests = files.map(async (path) => [path, digestBytes(await read(`${folder}${path}`))]);
    return {
      shipped: { packId, version, digest: digest(await Promise.all(digests)) },
      roles: await all(contents.roles, validateRoleDefinition),
      presets: await all(contents.policyPresets, validatePolicyPreset),
      workTypes: await all(contents.workTypes, validateWorkTypePackEntry),
    };
  };
  const packs = [await load("core"), await load("ticket")];
  const { tools } = await shipped("packages/contracts/documents/mcp-catalogue.v1.json", isCatalogue);
  return {
    common: await shipped("packages/packs/pack-core/defaults/common.yaml", validateCommonPackDefaults),
    presets: packs.flatMap(({ presets }) => presets),
    shippedPacks: packs.map((pack) => pack.shipped),
    roles: packs.flatMap(({ roles }) => roles),
    workTypes: packs.flatMap(({ workTypes }) => workTypes),
    /** Each work type with the pack it comes from, as the release pins it. */
    packedWorkTypes: packs.flatMap(({ shipped: { packId }, workTypes }) =>
      workTypes.map((entry) => ({ packId, entry })),
    ),
    catalogue: tools.filter(validateToolCatalogueEntry),
  };
}
