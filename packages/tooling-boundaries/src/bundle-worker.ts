// Child process of check C7: bundles each workflow zone with Temporal's real bundler and
// prints, as JSON, the files webpack resolved into each bundle. It runs apart from the gate
// so the gate stays synchronous and webpack's state never leaks between runs.
//
// argv[2]: JSON `{ zones: [{ zone, entry }], modules: [dir] }`, where `entry` is the absolute
// path of the zone's `index.ts` and `modules` are extra folders to resolve packages from.
// stdout: JSON `[{ zone, modules: [absolute path], error? }]`.

import { bundleWorkflowCode, DefaultLogger } from "@temporalio/worker";

type Hook = NonNullable<NonNullable<Parameters<typeof bundleWorkflowCode>[0]>["webpackConfigHook"]>;
type Config = Parameters<Hook>[0];
type Plugin = NonNullable<Config["plugins"]>[number];

/** The part of webpack's compiler this plugin uses. */
interface Compiler {
  readonly hooks: {
    readonly compilation: {
      tap(name: string, run: (compilation: Compilation) => void): void;
    };
  };
}
interface Compilation {
  readonly hooks: {
    readonly finishModules: { tap(name: string, run: (modules: Iterable<object>) => void): void };
  };
}

export interface BundleRequest {
  readonly zones: readonly { readonly zone: string; readonly entry: string }[];
  readonly modules: readonly string[];
}

export interface BundleResult {
  readonly zone: string;
  readonly modules: readonly string[];
  readonly error?: string;
}

/** Records the resource of every module webpack built, as the bundle's module list. */
function moduleList(into: Set<string>): Plugin {
  return {
    apply(compiler: Compiler): void {
      compiler.hooks.compilation.tap("boundaries-c7", (compilation) => {
        compilation.hooks.finishModules.tap("boundaries-c7", (modules) => {
          for (const module of modules) {
            if ("resource" in module && typeof module.resource === "string") into.add(module.resource);
          }
        });
      });
    },
  };
}

async function bundle(request: BundleRequest): Promise<BundleResult[]> {
  const results: BundleResult[] = [];
  for (const { zone, entry } of request.zones) {
    const modules = new Set<string>();
    const log: string[] = [];
    // The hook only observes, and adds folders to resolve from after the bundler's own: it
    // changes nothing the bundler forbids, and sets no ignoreModules.
    const webpackConfigHook = (config: Config): Config => ({
      ...config,
      resolve: { ...config.resolve, modules: [...(config.resolve?.modules ?? []), ...request.modules] },
      plugins: [...(config.plugins ?? []), moduleList(modules)],
    });
    try {
      await bundleWorkflowCode({
        workflowsPath: entry,
        logger: new DefaultLogger("ERROR", (entry) => log.push(entry.message)),
        webpackConfigHook,
      });
      results.push({ zone, modules: [...modules].sort() });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({ zone, modules: [...modules].sort(), error: [message, ...log].join("\n") });
    }
  }
  return results;
}

function isRequest(value: unknown): value is BundleRequest {
  const zones: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "zones") : undefined;
  const modules: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "modules") : undefined;
  return (
    Array.isArray(zones) &&
    zones.every((z) => typeof Reflect.get(z, "zone") === "string" && typeof Reflect.get(z, "entry") === "string") &&
    Array.isArray(modules) &&
    modules.every((m) => typeof m === "string")
  );
}

const request: unknown = JSON.parse(process.argv[2] ?? "null");
if (!isRequest(request)) throw new Error("bundle-worker: expected { zones: [{ zone, entry }], modules: [dir] }");
process.stdout.write(JSON.stringify(await bundle(request)));
