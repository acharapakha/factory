import { mock } from "bun:test";
import type { Commands } from "@acharapakha/factory-tooling/boundaries";
import * as typescript from "typescript/sync";
import { compilerTransport } from "./typescript.ts";

const NativeAPI = typescript.API;
const exports = { ...typescript };
class InProcessAPI extends NativeAPI {
  constructor(options?: ConstructorParameters<typeof NativeAPI>[0]) {
    const cwd = options && "cwd" in options ? options.cwd : undefined;
    super({ transport: compilerTransport(cwd ?? process.cwd()) });
  }
}

// Dependency-cruiser uses the compiler API internally. Give it the same compiler over WASM.
mock.module("typescript/sync", () => ({ ...exports, API: InProcessAPI }));

let sourceCompiler: InProcessAPI | undefined;
export const imports: NonNullable<Commands["imports"]> = {
  compiler: () => {
    sourceCompiler ??= new InProcessAPI();
    const api = sourceCompiler;
    return {
      createSourceFile: (path, source) => api.createSourceFile(path, source),
      parseConfigFile: (path) => api.parseConfigFile(path),
      close() {},
    };
  },
};
