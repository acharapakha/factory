import { extname, join } from "node:path";
import type { Plugin } from "vite";
import type { PageFile } from "./server.ts";

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

/** Builds the page in memory: nothing is written, and no path of a request ever reaches the disk. */
export async function pageFiles(plugins: Plugin[] = []): Promise<Map<string, PageFile>> {
  // Loaded only here: without its packages the board still starts and says what is missing.
  const { build } = await import("vite");
  const { buildTokensCss, themeBootScript } = await import("./themes.ts");
  const built = await build({
    root: join(import.meta.dirname, ".."),
    plugins,
    configFile: false,
    logLevel: "error",
    // Nothing in the page may be a data address of its own, which the page's policy would refuse.
    build: { write: false, assetsInlineLimit: 0 },
  });
  const files = new Map<string, PageFile>();
  function add(name: string, bytes: Uint8Array) {
    const type = TYPES[extname(name)];
    if (!type) throw new Error(`The page has a file of an unknown kind: ${name}`);
    files.set(name === "index.html" ? "/" : `/${name}`, { type, bytes });
  }
  for (const part of Array.isArray(built) ? built : "output" in built ? [built] : [])
    for (const file of part.output) add(file.fileName, Buffer.from(file.type === "chunk" ? file.code : file.source));
  if (!files.has("/")) throw new Error("The build gave no page");
  add("theme.css", Buffer.from(buildTokensCss()));
  add("theme.js", Buffer.from(themeBootScript()));
  return files;
}
