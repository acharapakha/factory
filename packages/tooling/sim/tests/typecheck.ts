import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { wasmURL } from "@typescript/typescript-wasip1-wasm";
import { API } from "typescript/sync";
import { instantiateWasmSync, WasmTransport } from "typescript/wasm";

export function typecheck(config: string, files: readonly string[], base: string): { status: number; out: string } {
  const instance = instantiateWasmSync(new WebAssembly.Module(readFileSync(wasmURL)));
  const transport = new WasmTransport({ instance, cwd: dirname(config) });
  for (const file of [config, base, join(dirname(config), "package.json"), ...files])
    transport.setFile(file, readFileSync(file, "utf8"));
  using api = new API({ transport });
  const parsed = api.parseConfigFile(config);
  using program = api.createProgram(parsed.fileNames, parsed.options);
  const diagnostics = [
    ...parsed.errors,
    ...program.getProgramDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ];
  return { status: diagnostics.length === 0 ? 0 : 1, out: diagnostics.map((d) => d.text).join("\n") };
}
