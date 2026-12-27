// The first update installs the admission table. Close it before the API listens, using the same owner,
// command checks, receipt and GetAdmission binding as on the wire. No other program gets the setup login.
import { randomUUID } from "node:crypto";
import { admissionBindings } from "../../apps/api/src/bindings/admission.ts";
import { databaseLogin, openDatabase } from "../../apps/api/src/bindings/database.ts";
import { clientAuth } from "../../apps/api/src/bindings/logins.ts";
import { parseRunnerProjects } from "../../apps/api/src/bindings/readiness.ts";
import { openChecks } from "../../apps/api/src/bindings/scan.ts";
import { validateAdmission } from "../../packages/contracts/src/index.ts";
import { scanJson } from "../../packages/features/gateway/src/api/index.ts";

async function closeStarts(env: NodeJS.ProcessEnv) {
  const projects = parseRunnerProjects(env.FACTORY_PROJECTS);
  const token = env.FACTORY_TOKEN ?? "";
  const login = await clientAuth(token).authenticate();
  if (!login.ok) throw new Error();
  const database = await databaseLogin(env);
  const checks = await openChecks(env, database.password);
  const { db, close } = await openDatabase(database, 1);
  try {
    const bindings = new Map(admissionBindings(db, "api"));
    const drain = bindings.get("DrainAdmission");
    const read = bindings.get("GetAdmission");
    if (!drain || !read) throw new Error();
    for (const projectId of projects) {
      const params = { projectId };
      const command = {
        commandId: randomUUID(),
        schemaId: "urn:factory:intake:DrainAdmission:1",
        payload: { draining: true },
      };
      const check = async () => {
        if ((await scanJson({ params, command }, checks, { token })) !== "clean") throw new Error();
      };
      await Promise.resolve(drain(login.value, command, params, undefined, check)).catch(() => {});
      const current = await read(login.value, undefined, params);
      if (!validateAdmission(current) || current.projectId !== projectId || !current.draining) throw new Error();
    }
  } finally {
    await close();
  }
}

try {
  await closeStarts(process.env);
} catch {
  console.error("Could not confirm closed admission before starting the API.");
  process.exitCode = 1;
}
