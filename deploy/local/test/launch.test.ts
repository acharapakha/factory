import assert from "node:assert/strict";
import { test } from "node:test";
import { IMAGE, id, PROJECT, recoveryHome } from "./home.ts";

// The launcher needs the ports and logins even when all the programs are stand-ins.
const service = { image: IMAGE, healthcheck: {}, networks: { test: {} } };
const ports = (port: number) => [{ host_ip: "127.0.0.1", published: String(port), target: port, protocol: "tcp" }];
const config = JSON.stringify({
  name: "test",
  networks: { test: { name: "test" } },
  volumes: { "postgres-data": { name: "test-data" } },
  services: {
    postgres: { ...service, ports: ports(5432), environment: { POSTGRES_DB: "test" } },
    temporal: { ...service, ports: ports(7233) },
    "temporal-ui": service,
    nats: service,
    jaeger: service,
    "trace-gate": service,
    "postgres-bootstrap": {
      image: IMAGE,
      environment: { FACTORY_MIGRATOR_PASSWORD: "test-migrator", FACTORY_APP_PASSWORD: "test-app" },
    },
  },
});

test("setup divides the machine and runners use installed places on start and resume", async (t) => {
  const { start, projectFile, put, putJson, snapshot, read } = recoveryHome(t, config);
  projectFile(2);
  const installed = (first: number, second: number) => ({
    state: "complete",
    projects: [...snapshot({ places: first }).projects, ...snapshot({ projectId: id(2), places: second }).projects],
  });
  putJson("installed", installed(3, 2));
  put(
    "apps/runner/src/main.ts",
    `
    import { writeFileSync } from "node:fs";
    const { FACTORY_PROJECTS: id, FACTORY_AGENT_PLACES: places, FACTORY_HOST_ID: host } = process.env;
    writeFileSync("runner-" + id, JSON.stringify(places ?? null));
    console.log("Runner ready for " + id + " on host " + host);
    setInterval(() => {}, 1000);`,
  );
  const { text } = await start("up");
  assert.match(text, /Room for 6 agents, limited by memory .*factory 4, repo2 2/);
  assert.match(text, /factory keeps 3 agents until a start without open tickets/);
  const counts = (name: string) => [PROJECT, id(2)].map((project) => read(`${name}-${project}`));
  assert.deepEqual(counts("places"), ["4", "2"]);
  assert.deepEqual(counts("runner"), ["3", "2"]);
  put("mounted", "");
  putJson("inventory", installed(4, 3));
  assert.doesNotMatch((await start("resume")).calls, /project setup/);
  assert.deepEqual(counts("runner"), ["4", "3"]);

  // The second project has open tickets, so the first gets only what is left.
  const [first, second] = installed(2, 3).projects;
  putJson("inventory", { state: "complete", projects: [first, { ...second, openWork: true }] });
  putJson("installed", installed(3, 3));
  assert.match((await start("up")).text, /Room for 6 agents, .*factory 3, repo2 3/);
  assert.equal(read(`places-${PROJECT}`), "3");
});
