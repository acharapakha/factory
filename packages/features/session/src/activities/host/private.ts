import { randomUUID } from "node:crypto";
import fs, { lstat, mkdir, rm } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import { digestBytes } from "@acharapakha/factory-contracts/digest";

export function hash(value: string) {
  return digestBytes(Buffer.from(value));
}
export class Refusal extends Error {}
export function interruption(signal: AbortSignal) {
  if (signal.reason instanceof Refusal) return signal.reason;
  return new Refusal(signal.reason instanceof Error && signal.reason.name === "TimeoutError" ? "deadline" : "stopped");
}
export function requireHost(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Refusal(code);
}
export function take<T>(result: { ok: true; value: T } | { ok: false }, code: string): T {
  if (!result.ok) throw new Refusal(code);
  return result.value;
}
export async function privateParent(path: string) {
  requireHost(isAbsolute(path), "private_folder_required");
  await mkdir(path, { mode: 0o700, recursive: true });
  const info = await lstat(path);
  requireHost(info.isDirectory() && info.uid === process.getuid?.() && !(info.mode & 0o077), "private_folder_required");
}
export async function read(path: string) {
  try {
    return await fs.readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}
export async function replace(path: string, text: string, mode = 0o600) {
  const temp = `${path}.${randomUUID()}.partial`;
  try {
    const file = await fs.open(temp, "wx", mode);
    try {
      await file.writeFile(text);
      await file.chmod(mode);
      await file.sync();
    } finally {
      await file.close();
    }
    await fs.rename(temp, path);
    const parent = await fs.open(dirname(path), "r");
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
  } finally {
    await rm(temp, { force: true });
  }
}
