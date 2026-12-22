// Worker thread of check C7: bundles each workflow zone with Temporal's real bundler and
// replies over its message port with the files webpack resolved into each bundle. It runs apart
// from the gate so `boundaries check` never loads the bundler and stays alive across calls
// in a fixture run so webpack is not cold-started per fixture.
//
// message: `{ zones: [{ zone, entry }], modules: [dir] }`, where `entry` is the absolute
// path of the workflow or contracts export target and `modules` are extra folders to resolve packages from.
// reply: `{ results: [{ zone, entry, modules: [absolute path], others: [module], error? }] }` or `{ error }`.

import { parentPort } from "node:worker_threads";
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
  /** The entry this result bundled, as the request named it. */
  readonly entry: string;
  /** The files webpack resolved into the bundle. */
  readonly modules: readonly string[];
  /** Modules with no file (context, external, raw), as `<class> <identifier>`. */
  readonly others: readonly string[];
  readonly error?: string;
}

/** What webpack calls a module without a file: its identifier, or its class name. */
function describe(module: object): string {
  const identifier: unknown = Reflect.get(module, "identifier");
  if (typeof identifier === "function") {
    const value: unknown = Reflect.apply(identifier, module, []);
    if (typeof value === "string") return value;
  }
  return `<${module.constructor.name}>`;
}

/** Records the resource of every module webpack built, and names each module without one. */
function moduleList(into: Set<string>, others: Set<string>): Plugin {
  return {
    apply(compiler: Compiler): void {
      compiler.hooks.compilation.tap("boundaries-c7", (compilation) => {
        compilation.hooks.finishModules.tap("boundaries-c7", (modules) => {
          for (const module of modules) {
            if ("resource" in module && typeof module.resource === "string") into.add(module.resource);
            else others.add(`${module.constructor.name} ${describe(module)}`);
          }
        });
      });
    },
  };
}

// A standalone contracts export can be a single file. Keep the module cache that
// Temporal patches even when webpack could inline the entire entry.
const contractsRuntime: Plugin = {
  apply(compiler) {
    compiler.hooks.compilation.tap("boundaries-c7", (compilation) => {
      compilation.hooks.additionalTreeRuntimeRequirements.tap("boundaries-c7", (_, requirements) => {
        requirements.add(compiler.webpack.RuntimeGlobals.require);
      });
    });
  },
};

async function bundle(request: BundleRequest): Promise<BundleResult[]> {
  const results: BundleResult[] = [];
  for (const { zone, entry } of request.zones) {
    const modules = new Set<string>();
    const others = new Set<string>();
    const log: string[] = [];
    // The hook records modules and adds fallback folders after the bundler's own. It
    // changes nothing the bundler forbids, and sets no ignoreModules.
    const webpackConfigHook = (config: Config): Config => ({
      ...config,
      // Measure contracts alone, without the SDK imports in Temporal's synthetic entry.
      ...(zone === "packages/contracts" ? { entry: [entry] } : {}),
      resolve: { ...config.resolve, modules: [...(config.resolve?.modules ?? []), ...request.modules] },
      plugins: [
        ...(config.plugins ?? []),
        zone === "packages/contracts" && contractsRuntime,
        moduleList(modules, others),
      ],
    });
    try {
      await bundleWorkflowCode({
        workflowsPath: entry,
        logger: new DefaultLogger("ERROR", (entry) => log.push(entry.message)),
        webpackConfigHook,
      });
      results.push({ zone, entry, modules: [...modules].sort(), others: [...others].sort() });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({
        zone,
        entry,
        modules: [...modules].sort(),
        others: [...others].sort(),
        error: [message, ...log].join("\n"),
      });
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

const port = parentPort;
if (port === null) throw new Error("bundle-worker requires a parent port");
port.on("message", async (message: unknown) => {
  if (!isRequest(message)) {
    port.postMessage({ error: "bundle-worker: expected { zones: [{ zone, entry }], modules: [dir] }" });
    return;
  }
  try {
    port.postMessage({ results: await bundle(message) });
  } catch (error) {
    port.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
