import {
  type AssemblyReceipt,
  type Digest,
  type LaunchContent,
  type TurnContent,
  type TurnExecution,
  validateSessionAssembly,
} from "@acharapakha/factory-contracts";
import { verifyLaunchContent, verifyTurnContent } from "@acharapakha/factory-contracts/digest";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";

export interface LaunchBinding {
  readonly itemId: string;
  readonly receipt: AssemblyReceipt;
  readonly content: LaunchContent;
  readonly profileId: string;
  readonly factoryTools: readonly string[];
  /** The program that the approved release names. */
  readonly cliDigest: Digest;
  /** Its bytes can stay the same when it only starts another program. */
  readonly cliVersion: string;
  readonly adapterVersion: string;
  readonly configDigest: Digest;
}

/**
 * Reads what control approved for a session from the project's file store. The receipt or execution names the
 * content by digest, so other content, or content of another project, is refused. Neither needs the database.
 */
export function contentReaders(files: Pick<ArtifactStore, "get">) {
  async function read(projectId: string, digest: string): Promise<unknown> {
    const found = await files.get(projectId, digest);
    if (!found.ok) throw new Error(`Session content is not readable: ${found.error.kind}`);
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(found.value));
    } catch {
      // The parser quotes the text it fails on.
      throw new Error("Session content is not JSON");
    }
  }
  return {
    async readLaunch(receipt: AssemblyReceipt): Promise<LaunchBinding> {
      const { projectId, assignmentId, sessionId, runId, provider } = receipt;
      const content = verifyLaunchContent(receipt, await read(projectId, receipt.launchContentDigest));
      if (!content) throw new Error("Launch content does not match its receipt");
      // The store checks the digest of the bytes. A resumed session keeps the attempt of its first assembly.
      const assembly = await read(projectId, receipt.assemblyDigest);
      if (
        !validateSessionAssembly(assembly) ||
        assembly.projectId !== projectId ||
        assembly.assignmentId !== assignmentId ||
        assembly.sessionId !== sessionId ||
        assembly.runId !== runId ||
        assembly.provider !== provider ||
        assembly.authorityCeilingRef !== receipt.authorityCeilingRef ||
        assembly.sandboxImageDigest !== content.sandboxImageDigest
      )
        throw new Error("The assembly does not match its receipt");
      const { profileId, cliDigest, adapterDigest, resolvedComponents } = assembly;
      const version = (kind: string, digest: Digest) => {
        const matches = resolvedComponents.filter((ref) => ref.kind === kind);
        if (matches.length !== 1 || matches[0]?.digest !== digest)
          throw new Error("The assembly does not identify one program and configuration");
        return matches[0].version;
      };
      return {
        itemId: assembly.itemId,
        receipt,
        content,
        profileId,
        factoryTools: resolvedComponents.filter(({ kind }) => kind === "tool").map(({ family }) => family),
        cliDigest,
        cliVersion: version("cli", cliDigest),
        adapterVersion: version("adapter", adapterDigest),
        configDigest: adapterDigest,
      };
    },
    async readTurn(execution: TurnExecution): Promise<{ execution: TurnExecution; content: TurnContent }> {
      const content = verifyTurnContent(
        execution,
        await read(execution.logicalTurn.projectId, execution.turnContentDigest),
      );
      if (!content) throw new Error("Turn content does not match its execution");
      return { execution, content };
    },
  };
}
