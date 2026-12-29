import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { wasmURL } from "@typescript/typescript-wasip1-wasm";
import { serverFS } from "typescript/fs";
import { API } from "typescript/sync";

const NativeAPI = API;

import { instantiateWasmSync, WasmTransport } from "typescript/wasm";

let module: WebAssembly.Module | undefined;

export function compilerTransport(cwd: string): WasmTransport {
  module ??= new WebAssembly.Module(readFileSync(wasmURL));
  return new WasmTransport({
    instance: instantiateWasmSync(module),
    cwd,
    fs: {
      directoryExists: (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false,
      fileExists: (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false,
      getAccessibleEntries(path) {
        const files: string[] = [];
        const directories: string[] = [];
        const symlinks: string[] = [];
        try {
          for (const entry of readdirSync(path, { withFileTypes: true })) {
            if (entry.isFile()) files.push(entry.name);
            else if (entry.isDirectory()) directories.push(entry.name);
            else if (entry.isSymbolicLink()) symlinks.push(entry.name);
          }
        } catch {
          // The compiler probes directories that may not be present.
        }
        return { files, directories, symlinks };
      },
      readFile(path) {
        try {
          return readFileSync(path, "utf8");
        } catch {
          return serverFS.useOS;
        }
      },
      realpath(path) {
        try {
          return realpathSync(path);
        } catch {
          return serverFS.identity;
        }
      },
      stat: serverFS.useOS,
      writeFile: serverFS.error,
      removeFile: serverFS.error,
    },
  });
}

export function typecheck(config: string): { status: number; stdout: string } {
  using api = new NativeAPI({ transport: compilerTransport(dirname(config)) });
  const parsed = api.parseConfigFile(config);
  using program = api.createProgram(parsed.fileNames, parsed.options);
  const diagnostics = [
    ...parsed.errors,
    ...program.getProgramDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ];
  return {
    status: diagnostics.length === 0 ? 0 : 1,
    stdout: diagnostics.map((d) => d.text).join("\n"),
  };
}
