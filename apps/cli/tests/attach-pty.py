"""Watch a real tmux client on the CLI's terminal, including its exit after viewer death."""

import fcntl
import os
import pty
import select
import struct
import subprocess
import sys
import termios
import time

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 30, 200, 0, 0))
modes = termios.ECHO | termios.ICANON | termios.ISIG
saved = termios.tcgetattr(slave)[3] & modes
child = subprocess.Popen(sys.argv[1:], stdin=slave, stdout=slave, stderr=slave)
deadline = time.monotonic() + 12
output = bytearray()
sent = False
try:
    while time.monotonic() < deadline:
        if select.select([master], [], [], 0.05)[0]:
            chunk = os.read(master, 8192)
            output.extend(chunk)
            sys.stdout.buffer.write(chunk)
            sys.stdout.buffer.flush()
            if not sent and b"Unknown tool" in output:
                os.write(master, b"\x02d")
                sent = True
        elif child.poll() is not None and termios.tcgetattr(slave)[3] & modes == saved:
            sys.exit(child.returncode)
    sys.exit(99)
finally:
    if child.poll() is None:
        child.terminate()
        child.wait()
    os.close(slave)
    os.close(master)
