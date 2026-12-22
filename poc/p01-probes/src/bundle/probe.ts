// Probe (d): the module list of bundleWorkflowCode, two ways: (1) the inline source map's `sources`,
// (2) a webpackConfigHook plugin that records every NormalModule resource after the build.
import { relative } from "node:path";
import { bundleWorkflowCode, DefaultLogger } from "@temporalio/worker";

const root = new URL("../../", import.meta.url).pathname;
const logger = new DefaultLogger("ERROR");
type Hook = NonNullable<Parameters<typeof bundleWorkflowCode>[0]["webpackConfigHook"]>;
type Cfg = Parameters<Hook>[0];

function fromSourceMap(code: string): string[] {
  const m = /\/\/# sourceMappingURL=data:application\/json;charset=utf-8;base64,([A-Za-z0-9+/=]+)\s*$/.exec(code);
  if (!m?.[1]) throw new Error("no inline source map");
  const map = JSON.parse(Buffer.from(m[1], "base64").toString("utf8")) as { sources: string[] };
  return map.sources;
}

for (const file of ["wf.ts", "wf-fetch.ts"]) {
  const workflowsPath = new URL(`./${file}`, import.meta.url).pathname;
  const viaHook = new Set<string>();
  const webpackConfigHook = (config: Cfg): Cfg => {
    config.plugins = [
      ...(config.plugins ?? []),
      {
        apply(compiler: { hooks: { compilation: { tap: (n: string, f: (c: CompilationLike) => void) => void } } }) {
          compiler.hooks.compilation.tap("p01-module-list", (compilation) => {
            compilation.hooks.finishModules.tap("p01-module-list", (modules) => {
              for (const mod of modules) if (mod.resource) viaHook.add(mod.resource);
            });
          });
        },
      } as unknown as NonNullable<Cfg["plugins"]>[number],
    ];
    return config;
  };
  const t0 = performance.now();
  const { code } = await bundleWorkflowCode({ workflowsPath, logger, webpackConfigHook });
  const ms = Math.round(performance.now() - t0);
  const sources = fromSourceMap(code);
  const rel = (p: string): string => relative(root, p.replace(/^webpack:\/\/\//, "/"));
  const ours = (l: string[]): string[] => l.map(rel).filter((p) => !p.includes("node_modules/.pnpm/@temporalio"));
  console.log(`== ${file}: ${code.length} bytes, ${ms} ms`);
  console.log(`  source map sources: ${sources.length} entries; hook resources: ${viaHook.size}`);
  console.log(`  non-@temporalio entries (source map): ${JSON.stringify(ours(sources))}`);
  console.log(`  non-@temporalio entries (hook):       ${JSON.stringify(ours([...viaHook]))}`);
  const tem = [...viaHook].filter((p) => p.includes("@temporalio")).map((p) => /@temporalio\+([^@]+)@/.exec(p)?.[1]);
  console.log(`  @temporalio packages in bundle (hook): ${JSON.stringify([...new Set(tem)])}`);
  console.log(`  pg in bundle: ${[...viaHook].some((p) => p.includes("/pg@"))}; fetch( in code: ${code.includes("fetch(")}`);
}
type CompilationLike = { hooks: { finishModules: { tap: (n: string, f: (m: Iterable<{ resource?: string }>) => void) => void } } };
