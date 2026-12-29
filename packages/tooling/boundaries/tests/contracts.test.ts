import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFixtureCatalogue } from "./catalogue.ts";
import { boundaries } from "./gate.ts";

const PACKAGE = join(import.meta.dirname, "..");
const TEMPORAL = "packages/contracts/temporal";

const c6 = async (root: string) => await boundaries("check", "--only", "C6", "--root", root);

function catalogueFixture(): string {
  const root = mkdtempSync(join(tmpdir(), "boundaries-c6-"));
  cpSync(join(PACKAGE, "fixtures/clean"), root, { recursive: true });
  writeFixtureCatalogue(root);
  return root;
}

const OBLIGATIONS = "packages/tooling/boundaries/pending.yaml";

describe("contracts", () => {
  // Why: a declaration read through a symlink could come from outside the repo, where no
  // review sees it; C6 must refuse it rather than trust it.
  it("C6 refuses a symlinked declaration and a symlinked declarations folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "boundaries-c6-"));
    const outside = mkdtempSync(join(tmpdir(), "boundaries-c6-outside-"));
    try {
      cpSync(join(PACKAGE, "fixtures/clean"), dir, { recursive: true });
      const declaration = join(dir, TEMPORAL, "activities/flow.greet.v1.yaml");
      renameSync(declaration, join(outside, "flow.greet.v1.yaml"));
      symlinkSync(join(outside, "flow.greet.v1.yaml"), declaration);
      const file = await c6(dir);
      if (file.status !== 1) expect.unreachable();
      expect(file.stdout).toMatch(
        /^C6 contracts-unreadable packages\/contracts\/temporal\/activities\/flow\.greet\.v1\.yaml: is a symlink/m,
      );

      rmSync(join(dir, TEMPORAL), { recursive: true });
      cpSync(join(PACKAGE, "fixtures/clean", TEMPORAL), join(outside, "temporal"), { recursive: true });
      symlinkSync(join(outside, "temporal"), join(dir, TEMPORAL));
      const folder = await c6(dir);
      if (folder.status !== 1) expect.unreachable();
      expect(folder.stdout).toMatch(/^C6 contracts-unreadable packages\/contracts\/temporal: is a symlink/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  describe("with root", () => {
    const makeFixture = () => catalogueFixture();
    let root: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      root = makeFixture();
      closeFixture = () => rmSync(root, { recursive: true, force: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    // No feature is a valid starting point only when every missing side is accounted for.
    it("C6 checks all three sides before the first feature and counts only listed gaps", async () => {
      rmSync(join(root, "packages/features"), { recursive: true });
      const missing = await c6(root);
      expect(missing.status, missing.stdout).toBe(1);
      expect(missing.stdout).toMatch(/^C6 wrong-implementer .*flow\.greet\.v1/m);
      expect(missing.stdout).toMatch(/^C6 undeclared-caller .*flow\.poke\.v1.*messaging\.dispatcher/m);
      expect(missing.stdout).toMatch(/^C6 receiver-mismatch .*flow\.poke\.v1.*flow\.FlowWorkflow/m);

      writeFileSync(
        join(root, OBLIGATIONS),
        `session:
  implementer: [flow.greet.v1]
flow:
  implementer: [flow.poke.v1]
  caller: [flow.greet.v1]
  receiver: [flow.poke.v1]
messaging:
  caller: [flow.poke.v1]
`,
      );
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(0);
      expect(run.stdout).toMatch(/^C6 pending obligations: 5$/m);
      const json = await boundaries("check", "--only", "C6", "--root", root, "--json");
      expect(JSON.parse(json.stdout).conformance.pendingObligations).toStrictEqual([
        "flow caller flow.greet.v1",
        "flow implementer flow.poke.v1",
        "flow receiver flow.poke.v1",
        "messaging caller flow.poke.v1",
        "session implementer flow.greet.v1",
      ]);
      expect(run.stdout).toMatch(/^C6 pending: flow\.future$/m);
    });

    it("C6 rejects each completed side and duplicate keys in the pending list", async () => {
      const file = join(root, OBLIGATIONS);
      writeFileSync(file, "flow: { caller: [flow.greet.v1], receiver: [flow.poke.v1] }\n");
      const stale = await c6(root);
      expect(stale.status, stale.stdout).toBe(1);
      expect(stale.stdout).toMatch(/^C6 stale-obligation .*flow caller flow\.greet\.v1/m);
      expect(stale.stdout).toMatch(/^C6 stale-obligation .*flow receiver flow\.poke\.v1/m);
      writeFileSync(file, "flow: { caller: [flow.greet.v1], caller: [flow.poke.v1] }\n");
      expect((await c6(root)).stdout).toMatch(/^C6 contracts-unreadable .*pending\.yaml/m);
      writeFileSync(file, "flow: { !!unknown caller: [flow.greet.v1] }\n");
      expect((await c6(root)).stdout).toMatch(/^C6 contracts-unreadable .*pending\.yaml/m);
      renameSync(file, join(root, "saved"));
      symlinkSync(join(root, "saved"), file);
      expect((await c6(root)).stdout).toMatch(/^C6 contracts-unreadable .*pending\.yaml: is a symlink/m);
    });

    // A dispatcher cannot call an activity, even if its feature has yet to be built.
    it("C6 rejects an impossible pending dispatch", async () => {
      rmSync(join(root, TEMPORAL), { recursive: true });
      const file = join(root, "packages/contracts/documents/catalogue.json");
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace('["flow.FlowWorkflow"]', '["flow.FlowWorkflow","review.dispatcher"]'),
      );
      writeFileSync(join(root, OBLIGATIONS), "review: { caller: [flow.greet.v1] }\n");
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^C6 undeclared-caller .*review\.dispatcher/m);
    });

    // Why: matching charters can be checked from published data alone, and pending names grant no rights.
    it("C6 reports conformance by feature and lists pending names separately", async () => {
      rmSync(join(root, TEMPORAL), { recursive: true });
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(0);
      expect(run.stdout).toMatch(/^C6 flow passed$/m);
      expect(run.stdout).toMatch(/^C6 session passed$/m);
      expect(run.stdout).toMatch(/^C6 pending: flow\.future$/m);
    });

    // Why: a broken catalogue must never silently switch the gate back to source declarations.
    it("C6 rejects a malformed catalogue even with valid YAML", async () => {
      writeFileSync(
        join(root, "packages/contracts/documents/catalogue.json"),
        '{"version":1,"pending":[],"declarations":[{}]}',
      );
      const run = await c6(root);
      if (run.status !== 1) expect.unreachable();
      expect(run.stdout).toMatch(/^C6 contracts-unreadable packages\/contracts\/documents\/catalogue.json:/m);
    });

    // Why: a missing reverse call belongs to the caller even when the finding points at the catalogue.
    it("C6 attributes a catalogue caller mismatch to its feature", async () => {
      rmSync(join(root, TEMPORAL), { recursive: true });
      const file = join(root, "packages/contracts/documents/catalogue.json");
      writeFileSync(file, readFileSync(file, "utf8").replace("flow.FlowWorkflow", "flow.OtherWorkflow"));
      const run = await c6(root);
      if (run.status !== 1) expect.unreachable();
      expect(run.stdout).toMatch(/^C6 flow failed: caller-not-authorized, undeclared-caller$/m);
      expect(run.stdout).toMatch(/^C6 session passed$/m);
    });

    // Why: a keys file alone proves no URN.
    it("C6 rejects missing settings references", async () => {
      const contracts = join(root, "packages/contracts");
      mkdirSync(join(contracts, "settings"));
      writeFileSync(join(contracts, "settings/keys.yaml"), "keys: []");
      const input = join(contracts, "schemas/flow/Greeting.schema.yaml");
      const id = "urn:factory:settings:SettingsApplyPoint:1";
      writeFileSync(input, `${readFileSync(input, "utf8")}  point: { $ref: "${id}" }\n`);
      const missing = await c6(root);
      expect(missing.status, missing.stdout).toBe(1);
      expect(missing.stdout).toMatch(/C6 open-input .*SettingsApplyPoint:1, which no schema declares/);
    });
  });

  describe("with root", () => {
    const makeFixture = () => mkdtempSync(join(tmpdir(), "boundaries-settings-"));
    let root: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      root = makeFixture();
      closeFixture = () => rmSync(root, { recursive: true, force: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    // Each generated schema gets its own input so the gate reports every unreadable shape in one run.
    it("C6 follows every generated settings schema and checks published map values", async () => {
      writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: ['apps/*', 'packages/*']");
      const contracts = join(root, "packages/contracts");
      mkdirSync(join(contracts, "documents"), { recursive: true });
      const source = join(PACKAGE, "../../contracts");
      for (const part of ["package.json", "schemas", "generated/schemas/settings"])
        cpSync(join(source, part), join(contracts, part), { recursive: true });
      const generated = join(contracts, "generated/schemas/settings");
      const files = readdirSync(generated);
      if (!files.includes("SettingsWriteCommand.schema.json")) expect.unreachable();
      const declarations = files.map((file) => {
        const { $id, title } = JSON.parse(readFileSync(join(generated, file), "utf8")) as {
          $id: string;
          title: string;
        };
        const input = `urn:fixture:flow:${title}Input:1`;
        writeFileSync(
          join(contracts, `schemas/${title}Input.schema.yaml`),
          JSON.stringify({
            $id: input,
            type: "object",
            additionalProperties: false,
            properties: { value: { $ref: $id } },
          }),
        );
        return {
          id: `flow.${title}.v1`,
          kind: "activity",
          execution: "control",
          owner: "flow",
          callers: ["flow.FlowWorkflow"],
          input,
        };
      });
      writeFileSync(
        join(contracts, "documents/catalogue.json"),
        JSON.stringify({ version: 1, declarations, pending: [] }),
      );
      mkdirSync(join(root, "packages/tooling/boundaries"), { recursive: true });
      const ids = declarations.map(({ id }) => id);
      writeFileSync(join(root, OBLIGATIONS), JSON.stringify({ flow: { implementer: ids, caller: ids } }));
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(0);
      // One branch that leaves the value open must keep the whole answer open.
      const effective = join(generated, "EffectiveSettings.schema.json");
      const closed = readFileSync(effective, "utf8");
      const answer = JSON.parse(closed) as { oneOf: { properties: { value: unknown } }[] };
      if (!answer.oneOf[0]) expect.unreachable();
      answer.oneOf[0].properties.value = {};
      writeFileSync(effective, JSON.stringify(answer));
      expect((await c6(root)).stdout).toMatch(
        /^C6 open-input .*flow\.EffectiveSettings\.v1.*property value that accepts any value/m,
      );
      writeFileSync(effective, closed);
      const values = join(generated, "SettingsValues.schema.json");
      const data = JSON.parse(readFileSync(values, "utf8")) as {
        properties: Record<string, { patternProperties?: Record<string, unknown> }>;
      };
      const patterns = Object.values(data.properties).find((p) => p.patternProperties)?.patternProperties;
      if (!patterns) expect.unreachable();
      for (const pattern of Object.keys(patterns)) patterns[pattern] = {};
      writeFileSync(values, JSON.stringify(data));
      expect((await c6(root)).stdout).toMatch(/^C6 open-input .*flow\.SettingsValues\.v1.*map whose values/m);
    });
  });

  describe("with root", () => {
    const makeFixture = () => catalogueFixture();
    let root: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      root = makeFixture();
      closeFixture = () => rmSync(root, { recursive: true, force: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    it("C6 refuses an absent contracts unit even without feature charters", async () => {
      for (const folder of readdirSync(join(root, "packages")))
        if (folder === "contracts" || folder.startsWith("feature-"))
          rmSync(join(root, "packages", folder), { recursive: true });
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^C6 contracts-unreadable packages\/contracts:/m);
    });

    it("workspace discovery refuses a linked contracts unit or a charter without its manifest", async () => {
      const contracts = join(root, "packages/contracts");
      renameSync(contracts, join(root, "saved"));
      symlinkSync(join(root, "saved"), contracts);
      expect((await c6(root)).stdout).toMatch(/^C6 unavailable: packages\/contracts is a symlink/m);
      rmSync(contracts);
      renameSync(join(root, "saved"), contracts);
      rmSync(join(contracts, "package.json"));
      expect((await c6(root)).stdout).toMatch(
        /^C6 unavailable: packages\/contracts has a CHARTER.md but no package.json/m,
      );
    });

    it("C6 requires the catalogue even after the generator folder is gone", async () => {
      const contracts = join(root, "packages/contracts");
      cpSync(join(PACKAGE, "../../contracts/package.json"), join(contracts, "package.json"));
      rmSync(join(contracts, "documents"), { recursive: true });
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^C6 contracts-unreadable packages\/contracts\/documents/m);
    });

    it("C6 requires explicit opt-in from a source-only fixture", async () => {
      const contracts = join(root, "packages/contracts");
      rmSync(join(contracts, "documents"), { recursive: true });
      if ((await c6(root)).status !== 0) expect.unreachable();
      writeFileSync(join(contracts, "package.json"), JSON.stringify({ name: "@fixture/contracts" }));
      if ((await c6(root)).status !== 1) expect.unreachable();
      writeFileSync(join(contracts, "package.json"), JSON.stringify({ name: "contracts", sourceOnlyFixture: true }));
      if ((await c6(root)).status !== 1) expect.unreachable();
    });

    it("C6 rejects a catalogue that omits an edited caller", async () => {
      const file = join(root, TEMPORAL, "activities/flow.greet.v1.yaml");
      writeFileSync(file, readFileSync(file, "utf8").replace("flow.FlowWorkflow", "flow.OtherWorkflow"));
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^C6 contracts-unreadable .*catalogue.*stale/m);
    });

    it("C6 marks both feature charters when their caller families collide", async () => {
      for (const name of ["a-1", "a1"]) {
        const dir = join(root, "packages/features", name);
        mkdirSync(dir);
        const charter = readFileSync(join(root, "packages/features/pipeline/CHARTER.md"), "utf8");
        writeFileSync(join(dir, "CHARTER.md"), charter.replaceAll("pipeline", name));
      }
      const run = await c6(root);
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/^C6 a-1 failed: contracts-unreadable$/m);
      expect(run.stdout).toMatch(/^C6 a1 failed: contracts-unreadable$/m);
    });
  });
});
