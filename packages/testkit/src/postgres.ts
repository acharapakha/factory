/// <reference path="./pg.d.ts" />
import { randomUUID } from "node:crypto";
import { type ActorRef, validateProjectId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { Client } from "pg";

const instanceProject = "00000000-0000-4000-8000-000000000000";
const secret = (role: string) => {
  const value = process.env[`${role.toUpperCase()}_PASSWORD`];
  if (!value) throw new Error(`No password for ${role}: run this through the live PostgreSQL script`);
  return value;
};

const connection = () => ({ host: "127.0.0.1", port: Number(process.env.POSTGRES_PORT), database: "factory" });

/** The login that owns the schema. Projects set up by the operator's command are checked and prepared with it. */
export async function operatorClient() {
  const client = new Client({ ...connection(), user: "factory_migrator", password: secret("factory_migrator") });
  await client.connect();
  return client;
}

/** A new active project with one service identity as its member. `instance` also opens the reserved project to it. */
export async function liveProject(name: string, { instance = false } = {}) {
  const projectId: string = randomUUID();
  if (!validateProjectId(projectId)) throw new Error("Invalid project");
  const actor: ActorRef = { instanceId: "local", actorId: `${name}-${projectId}`, kind: "service" };
  const { instanceId, kind, actorId } = actor;
  const key = digest({ instanceId, kind, actorId }).slice(7);
  const owner = await operatorClient();
  try {
    await owner.query("insert into public.projects values ($1,1,2,1)", [projectId]);
    await owner.query("insert into public.principals values (decode($1,'hex'),1,1)", [key]);
    const grant = (project: string, right: number) =>
      owner.query("insert into public.project_grants values (decode($1,'hex'),$2,$3,1,1)", [key, project, right]);
    await grant(projectId, 2);
    if (instance) {
      await owner.query("insert into public.projects values ($1,3,2,1) on conflict do nothing", [instanceProject]);
      await grant(instanceProject, 1);
    }
  } finally {
    await owner.end();
  }
  return {
    projectId,
    actor,
    /** Runs one statement as the schema owner in this project, to inspect what a service role cannot see. */
    async asOwner(text: string, values: readonly unknown[] = []) {
      const client = await operatorClient();
      try {
        await client.query(`set app.project_id='${projectId}'`);
        return (await client.query(text, [...values])).rows;
      } finally {
        await client.end();
      }
    },
    options: {
      ...connection(),
      password: { revealText: () => secret("factory_app") },
      max: 4,
      ready: { open: true as const },
    },
  };
}
