import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { StartSystem } from "../factory.ts";
import { recoveryHome } from "./home.ts";
import { offline } from "./start-command.ts";

export function startMachine() {
  const fixture = recoveryHome();
  const { root, put, config } = fixture;
  for (const program of ["gh", "claude"]) put(`bin/${program}`, "");
  const calls: string[] = [];
  let running = "";
  const system: StartSystem = {
    platform: "linux",
    ...offline,
    repository: root,
    nodeVersion: "26",
    checkProject: async () => [],
    async run(file, args, env) {
      if (file === "git") return args[2] === "rev-parse" ? "a".repeat(40) : "";
      if (file === "docker") {
        calls.push(args.join(" "));
        if (args[0] === "info") return "26 50000000000 8";
        if (args[0] === "context") return "unix:///socket";
        if (args[1] === "config") return config;
        if (args[1] === "ps") return running;
        return "";
      }
      if (args[0]?.endsWith("/fetch-gitleaks.ts")) {
        const cache = env.PLATFORM_SCAN_CACHE ?? join(dirname(args[0]), "../.cache");
        mkdirSync(cache, { recursive: true, mode: 0o700 });
        chmodSync(cache, 0o700);
        const binary = join(cache, "gitleaks");
        writeFileSync(binary, "stand-in", { mode: 0o700 });
        return binary;
      }
    },
  };
  return {
    ...fixture,
    system,
    calls,
    setRunning: (value: string) => {
      running = value;
    },
  };
}
