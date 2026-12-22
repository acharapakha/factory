// Live Temporal integration test for per-project namespace isolation (I-06) and worker routing.
// Requires a running Temporal server from deploy/local (use a separate Compose project name):
//   COMPOSE_PROJECT_NAME=factory-4a-live deploy/local/stack.sh up
//   TEMPORAL_ADDRESS=127.0.0.1:7233 node --test packages/platform/temporal/tests/temporal.live.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { implementActivity, type ProjectId } from "@acharapakha/factory-contracts";
import { Connection } from "@temporalio/client";
import { bundleWorkflowCode } from "@temporalio/worker";
import {
  buildRoute,
  clientFor,
  connectWorker,
  createWorkers,
  ensureProjectNamespace,
  RouteMismatchError,
} from "../src/index.ts";

const address = process.env.TEMPORAL_ADDRESS ?? `127.0.0.1:${process.env.TEMPORAL_PORT ?? "7233"}`;

// Why: two projects using the exact same local item ID must run in isolated namespaces without cross-project access.
test("two projects with the same item ID run in isolated namespaces without cross-project access", async (t) => {
  const p1 = randomUUID() as ProjectId;
  const p2 = randomUUID() as ProjectId;
  const sharedItemId = "same-item-001";

  const clientConn = await Connection.connect({ address });
  t.after(() => clientConn.close());

  const ns1 = await ensureProjectNamespace(clientConn, p1);
  const ns2 = await ensureProjectNamespace(clientConn, p2);
  assert.equal(ns1, `proj-${p1}`);
  assert.equal(ns2, `proj-${p2}`);

  const workflowBundle = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(new URL("./live-workflows.ts", import.meta.url)),
  });

  const workerConn = await connectWorker(address);
  t.after(() => workerConn.close());

  const group = await createWorkers({
    connection: workerConn,
    namespaceMode: "per_project",
    registrations: [
      { role: "control", projectId: p1, workflowBundle, activities: [] },
      { role: "control", projectId: p2, workflowBundle, activities: [] },
    ],
  });

  const runPromise = group.run();
  t.after(async () => {
    group.shutdown();
    await runPromise;
  });

  const c1 = clientFor(clientConn, p1);
  const c2 = clientFor(clientConn, p2);
  const route1 = buildRoute({ kind: "work_item", projectId: p1, itemId: sharedItemId });
  const route2 = buildRoute({ kind: "work_item", projectId: p2, itemId: sharedItemId });

  // Cross-project route is refused locally before reaching Temporal.
  await assert.rejects(() => c1.describe(route2), RouteMismatchError);
  await assert.rejects(
    () => c1.start(route2, "echoItemWorkflow", { projectId: p2, itemId: sharedItemId, canary: "cross" }),
    RouteMismatchError,
  );

  // Both projects run the same local workflow ID (`wi/same-item-001`) with distinct canaries.
  await c1.start(route1, "echoItemWorkflow", { projectId: p1, itemId: sharedItemId, canary: "canary-p1" });
  await c2.start(route2, "echoItemWorkflow", { projectId: p2, itemId: sharedItemId, canary: "canary-p2" });

  const out1 = await c1.result(route1);
  const out2 = await c2.result(route2);
  assert.deepEqual(out1, { projectId: p1, itemId: sharedItemId, canary: "canary-p1" });
  assert.deepEqual(out2, { projectId: p2, itemId: sharedItemId, canary: "canary-p2" });
});

// Why: control and host workers must start cleanly on separate queues (`control` vs `run.<hostId>`) in the same project namespace.
test("control worker and unversioned host runner poll separate queues in the same project namespace", async (t) => {
  const projectId = randomUUID() as ProjectId;
  const hostId = `host-${randomUUID().slice(0, 8)}`;

  const clientConn = await Connection.connect({ address });
  t.after(() => clientConn.close());
  await ensureProjectNamespace(clientConn, projectId);

  const workflowBundle = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(new URL("./live-workflows.ts", import.meta.url)),
  });

  const workerConn = await connectWorker(address);
  t.after(() => workerConn.close());

  const teardown = implementActivity("session.teardown.v1", async () => {
    throw new Error("not invoked directly in queue poll check");
  });

  const group = await createWorkers({
    connection: workerConn,
    namespaceMode: "per_project",
    registrations: [
      { role: "control", projectId, workflowBundle, activities: [], buildId: "live-build-1" },
      { role: "host", projectId, hostId, activities: [teardown] },
    ],
  });

  const runPromise = group.run();
  t.after(async () => {
    group.shutdown();
    await runPromise;
  });

  assert.equal(group.descriptors.length, 2);
  assert.equal(group.descriptors[0]?.taskQueue, "control");
  assert.equal(group.descriptors[1]?.taskQueue, `run.${hostId}`);
});
