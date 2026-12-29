import { mock } from "bun:test";
import type { Commands } from "@acharapakha/factory-tooling/boundaries";
import * as typescript from "typescript/sync";
import { compilerTransport } from "./typescript.ts";

const NativeAPI = typescript.API;
const exports = { ...typescript };
class InProcessAPI extends NativeAPI {
  private readonly retained = new Map<string, ReturnType<InstanceType<typeof NativeAPI>["createSourceFile"]>>();

  override get createSourceFile(): InstanceType<typeof NativeAPI>["createSourceFile"] {
    const parse = super.createSourceFile;
    return Object.assign(
      (path: string, source: string, options?: Parameters<typeof parse>[2]) => {
        if (options !== undefined) return parse(path, source, options);
        // Fixture roots are disposable. Parsing only needs the workspace-relative
        // filename (including its suffix) and contents.
        const fixturePath = path.replace(/^.*\/boundaries-[^/]+\/(?=(?:packages|apps)\/)/, "");
        const key = JSON.stringify([fixturePath, source]);
        let entry = this.retained.get(key);
        if (entry === undefined) {
          entry = parse(fixturePath, source);
          this.retained.set(key, entry);
        }
        // Dependency-cruiser disposes its handle after each read. Keep the
        // underlying handle live so its AST remains associated with this API.
        return new Proxy(entry, {
          get: (target, property) =>
            property === "dispose" || property === Symbol.dispose ? () => {} : Reflect.get(target, property, target),
        });
      },
      { gen: parse.gen },
    );
  }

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
