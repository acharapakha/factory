import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateRunId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { keepOfflineWork } from "../src/bindings/offline-takeover.ts";

test("takeover preserves the whole clone after the factory cleans its run folders", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "factory-takeover-")));
  try {
    const runId = "run_first";
    if (!validateRunId(runId)) throw new Error("Invalid test run ID");
    const runs = join(home, "data", "projects", "project", "runs");
    const workspace = join(runs, runId, "workspace");
    await mkdir(join(workspace, ".git"), { recursive: true });
    await writeFile(join(workspace, ".git", "HEAD"), "ref: refs/heads/work");
    await writeFile(join(workspace, "tracked"), "uncommitted edit");
    await writeFile(join(workspace, "untracked"), "untracked work");
    const output = join(home, "data", "project", "host", "outputs");
    await mkdir(output, { recursive: true });
    const transcript = `${runId}-transcript-9a7a5d19-69c3-4788-a197-70b895dec048`;
    await writeFile(join(output, transcript), "saved conversation");
    const keep = () =>
      keepOfflineWork(home, join(home, "data"), "project", "item", [
        { runId, program: "codex", model: "test", part: "worked" },
      ]);
    const { folders } = await keep();
    await rm(runs, { recursive: true });
    expect(folders).toHaveLength(1);
    const kept = folders[0];
    if (!kept?.transcripts) throw new Error("Missing transcripts");
    const { path, transcripts } = kept;
    expect(await readFile(join(transcripts, transcript), "utf8")).toBe("saved conversation");
    expect(await readFile(join(path, ".git", "HEAD"), "utf8")).toBe("ref: refs/heads/work");
    expect(await readFile(join(path, "tracked"), "utf8")).toBe("uncommitted edit");
    expect(await readFile(join(path, "untracked"), "utf8")).toBe("untracked work");
    await expect(keep()).rejects.toThrow("The run folders are missing");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("takeover restores the sealed writer commit alongside older parked work", async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "factory-takeover-")));
  try {
    const runId = "run_finished";
    const older = "run_older";
    if (!validateRunId(runId) || !validateRunId(older)) throw new Error("Invalid test run ID");
    const projectId = "project";
    const data = join(home, "data");
    const host = join(data, projectId, "host");
    const parked = join(data, "projects", projectId, "runs", "kept", "a".repeat(64), `${older}.${"b".repeat(64)}`);
    await mkdir(join(parked, ".git"), { recursive: true });
    await writeFile(join(parked, "draft"), "older uncommitted changes");

    const logicalTurn = { projectId, assignmentId: "assignment", logicalTurnSeq: 1 };
    const fence = { runId, attemptId: "attempt", generation: 1 };
    const batchId = "batch";
    const execution = {
      logicalTurn,
      fence,
      batchId,
      objectiveRef: "objective",
      deliveryIds: [],
      possiblySeen: false,
      turnContentDigest: digest("objective"),
    };
    const journalId = `journal-${digest({ logicalTurn, runId, attemptId: fence.attemptId }).slice(7)}`;
    const wipCommit = "c".repeat(40);
    const blank = `sha256:${"0".repeat(64)}`;
    const result = {
      variant: "completed",
      logicalTurn,
      fence,
      journalRef: journalId,
      journalDigest: blank,
      wipCommit,
      consumedDeliveryIds: [],
      stagedRequests: [],
      failureObservations: [],
      stopReason: "end",
      turnOutcome: "result",
      usageRef: journalId,
    };
    const record = {
      variant: "found",
      phase: "completed",
      logicalTurn,
      fence,
      projectId,
      runId,
      batchId,
      journalId,
      digest: blank,
      result,
    };
    const sealed = { execution, record, summaryDigest: digest("summary") };
    record.digest = digest(sealed);
    result.journalDigest = record.digest;

    const mirror = join(host, `${journalId}.git`);
    await mkdir(mirror, { recursive: true });
    await writeFile(join(host, `${journalId}.json`), JSON.stringify(sealed));
    const keep = (alreadyEnded = false) =>
      keepOfflineWork(
        home,
        data,
        projectId,
        "item",
        [
          { runId: older, program: "codex", model: "test", part: "worked" },
          { runId, program: "codex", model: "test", part: "worked" },
        ],
        {
          alreadyEnded,
          checkout: async (target, repository) => {
            expect(repository).toEqual({ path: mirror, baseRevision: wipCommit });
            await writeFile(join(target, "committed"), "finished writer changes");
            return ok(undefined);
          },
        },
      );
    const { folders } = await keep();
    expect(folders).toHaveLength(2);
    const [olderCopy, finishedCopy] = folders;
    if (!olderCopy || !finishedCopy) throw new Error("Missing work copies");
    await rm(mirror, { recursive: true });
    await expect(keep()).rejects.toThrow(`The saved Git mirror for run ${runId} is missing`);
    const cancelled = await keep(true);
    expect(cancelled.unavailableChanges).toEqual([{ runId, revision: wipCommit }]);
    expect(cancelled.folders).toHaveLength(1);
    const [cancelledCopy] = cancelled.folders;
    if (!cancelledCopy) throw new Error("Missing cancelled work copy");
    expect(await readFile(join(cancelledCopy.path, "draft"), "utf8")).toBe("older uncommitted changes");
    await writeFile(mirror, "invalid mirror");
    await expect(keep(true)).rejects.toThrow(`The saved Git mirror for run ${runId} is missing or unreadable`);
    await rm(mirror);
    await mkdir(mirror);
    await rm(join(data, "projects", projectId, "runs"), { recursive: true });
    const {
      folders: [onlyCopy],
    } = await keep();
    if (!onlyCopy) throw new Error("Missing finished work");
    await rm(host, { recursive: true });
    expect(await readFile(join(olderCopy.path, "draft"), "utf8")).toBe("older uncommitted changes");
    expect(await readFile(join(finishedCopy.path, "committed"), "utf8")).toBe("finished writer changes");
    expect(await readFile(join(onlyCopy.path, "committed"), "utf8")).toBe("finished writer changes");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
