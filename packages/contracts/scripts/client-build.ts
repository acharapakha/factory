import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { rolldown } from "rolldown";
import { lintedSchemas } from "./generate.ts";
import { parseId } from "./schemas.ts";

export const CONTRACTS = resolve(import.meta.dirname, "..");
export const ROOT = resolve(CONTRACTS, "../..");
export const WORDS = "src/words/en.json";
// The current document, like the SDK beside it. The published baseline keeps each shape as it first came out.
const OPENAPI = "documents/openapi.public.v1.json";
const ENTRIES = { sdk: "src/sdk", words: "src/words/index" };

function write(file: string, value: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, value);
}

function copy(source: string, file: string) {
  mkdirSync(dirname(file), { recursive: true });
  copyFileSync(source, file);
}

async function bundle(folder: string) {
  const builder = await rolldown({
    cwd: CONTRACTS,
    input: Object.fromEntries(Object.entries(ENTRIES).map(([name, path]) => [name, `${path}.ts`])),
    platform: "browser",
  });
  const licenses = new Map<string, string>();
  try {
    const { output } = await builder.write({ dir: folder, format: "esm", minify: true });
    for (const chunk of output) {
      if (chunk.type !== "chunk") continue;
      for (const id of chunk.moduleIds) {
        const dependency = /^(.*\/node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(id);
        const [, directory, name] = dependency ?? [];
        if (directory && name) licenses.set(name, join(directory, "LICENSE"));
      }
    }
  } finally {
    await builder.close();
  }
  for (const [name, file] of licenses) copy(file, join(folder, "licenses", `${name}.txt`));
}

function declarations(folder: string, scratch: string) {
  const emit = join(scratch, "declarations");
  execFileSync(
    join(ROOT, "node_modules/.bin/tsc"),
    ["-p", join(CONTRACTS, "scripts/client-types.json"), "--outDir", emit],
    { stdio: "inherit" },
  );

  // Keep the declaration graph of the two exports. The generated index also re-exports
  // runtime validators, which are implementation details of the bundled SDK.
  const seen = new Set<string>();
  function visit(path: string) {
    if (seen.has(path)) return;
    seen.add(path);
    let source = readFileSync(join(emit, path), "utf8");
    if (path === "generated/index.d.ts")
      source = `${source
        .split("\n")
        .filter((line) => line.startsWith("export type "))
        .join("\n")}\n`;
    const from = dirname(path);
    source = source.replace(/(\bfrom |\bimport\()"([^"]+)"/g, (_, prefix: string, specifier: string) => {
      const target =
        specifier === "@acharapakha/factory-contracts/kernel"
          ? "kernel/src/index.d.ts"
          : join(from, specifier.replace(/\.(?:ts|js)$/, ".d.ts"));
      if (!specifier.startsWith(".") && specifier !== "@acharapakha/factory-contracts/kernel")
        throw new Error(`External declaration in ${path}: ${specifier}`);
      visit(target);
      const local = relative(from, target)
        .split(sep)
        .join("/")
        .replace(/\.d\.ts$/, ".js");
      return `${prefix}"${local.startsWith(".") ? local : `./${local}`}"`;
    });
    write(join(folder, "types", path), source);
  }
  for (const path of Object.values(ENTRIES)) visit(`${path}.d.ts`);
}

function examples(folder: string, components: Record<string, unknown>) {
  // With the settings, which come from their catalogue.
  const { schemas } = lintedSchemas(CONTRACTS);
  if (schemas === undefined) throw new Error("Cannot select client examples from invalid schemas. Run pnpm run check.");
  for (const { schema } of schemas) {
    const id = parseId(String(schema.$id));
    if (id === undefined || !Object.hasOwn(components, `${id.name}_v${id.major}`)) continue;
    const path = `${id.family}/${id.name}`;
    const source = join(CONTRACTS, "fixtures/valid", path);
    if (!existsSync(source)) continue;
    for (const file of readdirSync(source, { withFileTypes: true })) {
      if (file.isFile() && file.name.endsWith(".json") && !file.name.startsWith("."))
        copy(join(source, file.name), join(folder, "examples", path, file.name));
    }
  }
}

export async function buildClient(folder: string, scratch: string, version: string): Promise<string> {
  const document: { info: { version: string }; components: { schemas: Record<string, unknown> } } = JSON.parse(
    readFileSync(join(CONTRACTS, OPENAPI), "utf8"),
  );
  if (version.split(".")[0] !== document.info.version.split(".")[0])
    throw new Error(`Client version must use the HTTP major from ${OPENAPI}.`);
  const manifest = {
    name: "@acharapakha/factory-client",
    type: "module",
    license: "PolyForm-Noncommercial-1.0.0",
    exports: {
      ...Object.fromEntries(
        Object.entries(ENTRIES).map(([name, path]) => [
          `./${name}`,
          { types: `./types/${path}.d.ts`, default: `./${name}.js` },
        ]),
      ),
      "./*.json": "./*.json",
    },
  };
  mkdirSync(folder, { recursive: true });
  await bundle(folder);
  declarations(folder, scratch);
  copy(join(CONTRACTS, OPENAPI), join(folder, "http/openapi.public.v1.json"));
  copy(join(CONTRACTS, WORDS), join(folder, "words/words.json"));
  const apple: { swift: string; cases: string } = JSON.parse(
    execFileSync(process.execPath, [join(ROOT, "scripts/apple-words.ts")], { encoding: "utf8" }),
  );
  write(join(folder, "words/Words.swift"), apple.swift);
  write(join(folder, "cases/words.json"), apple.cases);
  copy(join(CONTRACTS, "fixtures/clients/board-cases.json"), join(folder, "cases/board.json"));
  examples(folder, document.components.schemas);
  copy(join(ROOT, "LICENSE"), join(folder, "LICENSE"));
  for (const file of ["README.md", "CHANGES.md"]) copy(join(CONTRACTS, "client", file), join(folder, file));

  // Hash filenames and contents before adding the version, independent of tar metadata.
  const hash = createHash("sha256").update(JSON.stringify(manifest));
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"));
  for (const file of files.sort()) {
    const digest = createHash("sha256")
      .update(readFileSync(join(folder, file)))
      .digest("hex");
    hash.update(JSON.stringify([file, digest]));
  }
  write(join(folder, "package.json"), `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
  return hash.digest("hex");
}
