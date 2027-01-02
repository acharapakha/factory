import { expect, test } from "bun:test";
import { mkdirSync, mkdtempDisposableSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { openPlaces } from "../src/bindings/places.ts";

// Why: the owner moved the project to the sandbox and removed the old tools. The file's folders may not stop a start then.
test("a folder of the project file that is gone stops only the tickets that work on this computer", async () => {
  using root = mkdtempDisposableSync(join(tmpdir(), "places-"));
  const base = realpathSync(root.path);
  for (const name of ["data", "proxy"]) mkdirSync(join(base, name));
  const proxy = {
    hosts: [],
    idFile: join(base, "proxy/id"),
    portFile: join(base, "proxy/port"),
    settingsFile: join(base, "proxy/settings.json"),
  };
  writeFileSync(proxy.idFile, "proxy");
  writeFileSync(proxy.portFile, "9123");
  const projectId = crypto.randomUUID();
  if (!validateProjectId(projectId)) expect.unreachable();
  const log: string[] = [];
  const places = await openPlaces(
    {
      dataRoot: join(base, "data"),
      factoryHome: base,
      proxy,
      environment: { run: "machine", readable: [join(base, "gone")] },
    },
    projectId,
    async ({ itemId }) => (itemId === "moved" ? { place: "sandbox", readable: [], commands: {}, choices: 1 } : null),
    (line) => log.push(line),
    async () => null,
  );
  expect(log.join("\n")).toMatch(/No ticket can work directly on this computer.*gone can't be opened/);
  expect((await places.of("moved")).place).toStrictEqual(places.sandbox);
  await expect(places.of("earlier")).rejects.toThrow("machine_unavailable");
});
