import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { PageFile } from "./server.ts";

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

/** Builds the page and reads it into memory, so that no path of a request ever reaches the disk. */
export async function pageFiles(): Promise<Map<string, PageFile>> {
  const root = join(import.meta.dirname, "..");
  // Loaded only here: without its packages the board still starts and says what is missing.
  const { build } = await import("vite");
  await build({
    root,
    configFile: false,
    logLevel: "error",
    // Nothing in the page may be a data address of its own, which the page's policy would refuse.
    build: { outDir: "dist", emptyOutDir: true, assetsInlineLimit: 0 },
  });
  const dist = join(root, "dist");
  const files = new Map<string, PageFile>();
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const type = TYPES[extname(entry.name)];
    if (!type) throw new Error(`The page has a file of an unknown kind: ${entry.name}`);
    const path = join(entry.parentPath, entry.name);
    files.set(path === join(dist, "index.html") ? "/" : path.slice(dist.length), { type, bytes: readFileSync(path) });
  }
  return files;
}
