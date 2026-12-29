import { runProxy } from "./bindings/start.ts";

if (import.meta.main) {
  const proxy = await runProxy(process.argv.slice(2), process.env, {
    stdout: (line) => process.stdout.write(line),
    stderr: (line) => process.stderr.write(line),
    exit: (code) => {
      process.exitCode = code;
    },
  });
  if (proxy) for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void proxy.stop());
}
