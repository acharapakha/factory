import { extname, join } from "node:path";
import { themeBootScript } from "./page/themes.ts";
import type { PageFile } from "./server.ts";

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

/** Builds the page in memory: nothing is written, and no path of a request ever reaches the disk. */
export async function pageFiles(): Promise<Map<string, PageFile>> {
  // Loaded only here: without its packages the board still starts and says what is missing.
  const { build } = await import("vite");
  const built = await build({
    root: join(import.meta.dirname, ".."),
    configFile: false,
    logLevel: "error",
    // Nothing in the page may be a data address of its own, which the page's policy would refuse.
    build: { write: false, assetsInlineLimit: 0 },
  });
  const files = new Map<string, PageFile>();
  for (const part of Array.isArray(built) ? built : "output" in built ? [built] : [])
    for (const file of part.output) {
      const type = TYPES[extname(file.fileName)];
      if (!type) throw new Error(`The page has a file of an unknown kind: ${file.fileName}`);
      const bytes = Buffer.from(file.type === "chunk" ? file.code : file.source);
      files.set(file.fileName === "index.html" ? "/" : `/${file.fileName}`, { type, bytes });
    }
  if (!files.has("/")) throw new Error("The build gave no page");
  files.set("/theme.js", {
    type: TYPES[".js"] ?? "text/javascript; charset=utf-8",
    bytes: Buffer.from(themeBootScript()),
  });
  return files;
}
