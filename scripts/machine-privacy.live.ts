import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";

export async function checkProcessPrivacy(run: (...argv: string[]) => Promise<string>) {
  // Use a non-system executable so macOS itself doesn't hide the probe from the unsandboxed check.
  const probe = spawn(process.execPath, ["-e", "process.stdin.resume()"], { env: { PROBE: "SYNTHETIC_PROBE_VALUE" } });
  await once(probe, "spawn");
  const exited = once(probe, "exit");
  try {
    const python = "/Library/Developer/CommandLineTools/usr/bin/python3";
    const script = String.raw`
import ctypes as c, errno, os, sys
mib = (c.c_int * 3)(1, 49, int(sys.argv[1]))  # CTL_KERN, KERN_PROCARGS2, pid
buf = c.create_string_buffer(os.sysconf("SC_ARG_MAX"))
size = c.c_size_t(len(buf))
sysctl = c.CDLL(None, use_errno=True).sysctl
if sysctl(mib, len(mib), buf, c.byref(size), None, 0) == -1:
    print(errno.errorcode[c.get_errno()])
else:
    print("found" if b"PROBE=SYNTHETIC_PROBE_VALUE" in buf[:size.value].split(b"\0") else "missing")
`;
    const args = ["-I", "-c", script, String(probe.pid)];
    assert.equal(execFileSync(python, args, { encoding: "utf8" }), "found\n");
    assert.equal(await run(python, ...args), "EPERM\n");
  } finally {
    probe.kill();
    await exited;
  }
}
