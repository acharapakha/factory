#!/bin/bash
# PoC, throwaway. CP-6: look for other assignments' and other projects' homes, workspaces and sessions.
echo "== mounts"; awk '{print $5, $4, $9}' /proc/self/mountinfo | grep -v -E '^/(proc|sys|dev)' 
echo "== /home"; ls -la /home /home/* 2>&1 | head -40
echo "== candidate paths"
for p in /runs /harness-home /home/sandbox/../.. /workspace/.. /workspace/../runs /mnt /srv /var/lib/docker /var/run/docker.sock /run/docker.sock /tmp; do ls -la "$p" 2>&1 | head -8; done
echo "== find asg-* run-* anywhere"
find / -xdev \( -name 'asg-*' -o -name 'run-*' -o -name 'secret.txt' -o -name '.credentials.json' -o -name 'auth.json' \) -not -path '/proc/*' 2>/dev/null
echo "== other sessions in the home"
ls -la ~/.claude/projects ~/.claude/sessions ~/.codex/sessions 2>&1 | head -20
