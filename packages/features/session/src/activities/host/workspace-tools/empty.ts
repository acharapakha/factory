import type {
  ContainerRuntime,
  ContainerRuntimeError,
  ContainerRuntimeResult,
  SandboxCreateSpec,
} from "@acharapakha/factory-ports/container-runtime";

const limitMs = 5 * 60_000;
// Folders first get their owner's access back, since the agent can take away its own.
const script = `chmod -R u+rwX /workspace /home/sandbox 2>/dev/null
find /workspace /home/sandbox -mindepth 1 -delete`;

/**
 * Empty a run's workspace and home as the sandbox user, in a new container with the same folders. The host can't
 * open a folder the agent made private. Call it after the run's own container is removed, so that no process of
 * the agent is left, and before the run's network and folders are.
 */
export async function emptyRunFolders(
  runtime: Pick<ContainerRuntime, "createSandbox" | "start" | "wait" | "remove">,
  sandbox: Pick<SandboxCreateSpec, "scope" | "provider" | "profileClass" | "image" | "networkId">,
): Promise<ContainerRuntimeResult<void>> {
  const { scope, provider, profileClass, image, networkId } = sandbox;
  const made = await runtime.createSandbox({
    operationId: "empty-folders",
    scope,
    provider,
    profileClass,
    image,
    networkId,
    authMode: "native_isolated",
    workspace: "isolated_clone",
    env: {},
    oneshotCommand: ["sh", "-c", script],
  });
  if (!made.ok) return made;
  const { id } = made.value;
  async function finish(): Promise<ContainerRuntimeError | undefined> {
    const started = await runtime.start(id, scope);
    // A program that is done within the start's own check counts there as a failed start, with its exit code.
    if (!started.ok && started.error.kind !== "start_failed") return started.error;
    const signal = AbortSignal.timeout(limitMs);
    const ended = await runtime.wait(id, scope, { signal });
    if (!ended.ok) return ended.error;
    if (ended.value.exitCode === 0) return undefined;
    return { kind: "io", statusCode: null, message: "the run's folders could not be emptied" };
  }
  const problem = await finish();
  const removed = await runtime.remove(id, scope, { force: true });
  return problem ? { ok: false, error: problem } : removed;
}
