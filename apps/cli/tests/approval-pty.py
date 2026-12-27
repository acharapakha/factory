"""Run the CLI with all three streams attached to the same pseudo-terminal."""

import os
import pty
import select
import signal
import subprocess
import sys
import termios
import time

# The test stops this helper when it runs out of time. Then the command below has to end too.
signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
answer = sys.stdin.buffer.read()
master, slave = pty.openpty()
saved = termios.tcgetattr(slave)
child = subprocess.Popen(sys.argv[1:], stdin=slave, stdout=slave, stderr=slave)
output = bytearray()
sent = visible = False
deadline = time.monotonic() + 8
try:
    while time.monotonic() < deadline:
        if select.select([master], [], [], 0.05)[0]:
            output.extend(os.read(master, 8192))
        elif child.poll() is not None:
            break
        if not sent and b"Type yes to approve this digest:" in output:
            os.write(master, answer)
            sent = visible = True
        if not sent and b"One-time approval code:" in output:
            if termios.tcgetattr(slave)[3] & termios.ECHO:
                raise RuntimeError("Terminal echo is enabled at the code prompt")
            command = subprocess.check_output(["ps", "-o", "command=", "-p", str(child.pid)])
            if answer and answer.rstrip() in command:
                raise RuntimeError("Approval code appeared in the process list")
            os.write(master, answer)
            sent = True
    else:
        raise RuntimeError("Approval command timed out")
    if termios.tcgetattr(slave) != saved:
        raise RuntimeError("Terminal settings changed")
    if sent and not visible and answer.rstrip() and answer.rstrip() in output:
        raise RuntimeError("Approval code appeared in terminal output")
    sys.stdout.buffer.write(output)
    sys.exit(child.returncode)
finally:
    if child.poll() is None:
        child.kill()
        child.wait()
    os.close(slave)
    os.close(master)
