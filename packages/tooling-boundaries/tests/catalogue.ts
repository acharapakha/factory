import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

/** Publish the declarations of the clean fixture for tests of a catalogue-backed unit. */
export function writeFixtureCatalogue(root: string): void {
  const declarations = ["activities/flow.greet.v1.yaml", "signals/flow.poke.v1.yaml"].map((path): unknown =>
    parse(readFileSync(join(root, "packages/contracts/temporal", path), "utf8")),
  );
  const documents = join(root, "packages/contracts/documents");
  mkdirSync(documents);
  writeFileSync(
    join(documents, "catalogue.json"),
    JSON.stringify({ version: 1, declarations, pending: ["flow.future"] }),
  );
}
