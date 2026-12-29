import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Commands, runGate as check, execute } from "@acharapakha/factory-tooling/boundaries";
import { imports } from "./compiler.ts";

const scan = new Bun.Transpiler({ loader: "ts" });
// Supply the files a bundler sees without executing any fixture code.
export const commands: Commands = {
  imports,
  bundle: async (request) =>
    request.zones.map(({ zone, entry }) => {
      const modules = new Set<string>(),
        others: string[] = [];
      function visit(file: string) {
        if (modules.has(file)) return;
        modules.add(file);
        if (file.includes("?") || file.includes("#") || file.endsWith(".json") || file.includes("/@temporalio/"))
          return;
        const source = readFileSync(file, "utf8");
        // Webpack includes every matching file in a dynamic import context.
        for (const match of source.matchAll(/import\(`([^$`]+)\$\{/g)) others.push(`ContextModule ${match[1]}`);
        for (const { path } of scan.scanImports(source)) {
          if (path.startsWith("__temporal_")) {
            others.push(`RawModule ignored|${dirname(file)}|${path}`);
            continue;
          }
          const [name] = path.split(/[?#]/);
          if (!name) continue;
          let target: string;
          try {
            // Resolve links on every request. Bun caches package resolutions across install changes.
            let folder = dirname(file);
            while (
              dirname(folder) !== folder &&
              !existsSync(
                join(
                  folder,
                  "node_modules",
                  name
                    .split("/")
                    .slice(0, name.startsWith("@") ? 2 : 1)
                    .join("/"),
                ),
              )
            )
              folder = dirname(folder);
            const local = join(folder, "node_modules", name);
            const entry = join(local, "index.js");
            if (existsSync(join(local, "index.webpack.js"))) target = realpathSync(join(local, "index.webpack.js"));
            else if (existsSync(entry)) target = realpathSync(entry);
            else if (existsSync(join(local, "package.json")))
              target = Bun.resolveSync(realpathSync(local), dirname(file));
            else if (existsSync(join(dirname(local), "package.json"))) {
              const manifest = JSON.parse(readFileSync(join(dirname(local), "package.json"), "utf8"));
              const subpath = manifest.exports?.[`./${name.split("/").at(-1)}`];
              target =
                typeof subpath === "string"
                  ? realpathSync(join(dirname(local), subpath))
                  : Bun.resolveSync(name, dirname(file));
            } else target = Bun.resolveSync(name, dirname(file));
          } catch {
            target = Bun.resolveSync(name, dirname(request.modules[0] ?? ""));
          }
          if (target.startsWith("/")) visit(target + path.slice(name.length));
        }
      }
      try {
        visit(entry);
      } catch (error) {
        return { zone, entry, modules: [...modules], others, error: String(error) };
      }
      return { zone, entry, modules: [...modules], others };
    }),
  lint: (root, paths) => {
    const config = readFileSync(join(root, "biome.json"), "utf8");
    const diagnostics = paths.flatMap((path) =>
      readFileSync(join(root, path), "utf8")
        .split("\n")
        .flatMap((source, index) => {
          if (
            !config.includes("biome.purity.json") ||
            !source ||
            source.startsWith("//") ||
            (path.includes("/domain/") && config.includes("noRestrictedGlobals") && source.includes("Date.now"))
          )
            return [];
          const category = source.includes("Math.random")
            ? "plugin"
            : source.startsWith("import")
              ? "lint/style/noRestrictedImports"
              : "lint/style/noRestrictedGlobals";
          return [
            { path, line: index + 1, category, message: "domain: no Math.random. Take randomness through Random" },
          ];
        }),
    );
    return { status: diagnostics.length ? 1 : 0, diagnostics };
  },
  git: () => {
    throw new Error("Missing diff fixture");
  },
};
export const runGate = (root: string, checks: Parameters<typeof check>[1]) => check(root, checks, commands);
export async function invoke(options: Commands, temp: string | undefined, ...args: string[]) {
  let stdout = "",
    stderr = "";
  const status = await execute(
    args,
    (line) => {
      stdout += line;
    },
    (line) => {
      stderr += line;
    },
    { ...commands, ...options },
    temp,
  );
  return { status, stdout, stderr };
}
export const boundaries = (...args: string[]) => invoke({}, undefined, ...args);
