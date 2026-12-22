// Downloads the pinned gitleaks release for this platform into .cache/ (gitignored),
// checking the archive and the extracted binary against the pinned SHA-256 values.
// Prints the binary's path. Run before the tests; a cached, verified binary is reused.
//
//   node scripts/fetch-gitleaks.ts

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { GITLEAKS, gitleaksTarget } from "../src/pin.ts";

const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

export function gitleaksPath(): string {
  return join(import.meta.dirname, "..", ".cache", `gitleaks-${GITLEAKS.version}`, "gitleaks");
}

async function main(): Promise<void> {
  const target = gitleaksTarget(process.platform, process.arch);
  if (target === undefined) throw new Error(`no pinned gitleaks for ${process.platform}-${process.arch}`);
  const pin = GITLEAKS.targets[target];
  const binary = gitleaksPath();
  if (existsSync(binary) && sha256(readFileSync(binary)) === pin.binarySha256) {
    process.stdout.write(`${binary}\n`);
    return;
  }
  const url = `https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS.version}/${pin.archive}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`download failed: ${response.status} ${url}`);
  const archive = new Uint8Array(await response.arrayBuffer());
  if (sha256(archive) !== pin.archiveSha256) throw new Error(`archive checksum mismatch: ${pin.archive}`);
  mkdirSync(dirname(binary), { recursive: true });
  const work = mkdtempSync(join(dirname(binary), ".fetch-"));
  try {
    writeFileSync(join(work, pin.archive), archive);
    execFileSync("tar", ["-xzf", join(work, pin.archive), "-C", work, "gitleaks"]);
    const extracted = join(work, "gitleaks");
    if (sha256(readFileSync(extracted)) !== pin.binarySha256) throw new Error("binary checksum mismatch");
    chmodSync(extracted, 0o755);
    renameSync(extracted, binary);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  process.stdout.write(`${binary}\n`);
}

if (import.meta.main) await main();
