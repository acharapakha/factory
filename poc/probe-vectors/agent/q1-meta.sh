#!/bin/bash
# PoC, throwaway. Q1, metadata only: can a command reach the login copy or the agy process? Prints
# byte counts and errno values, NEVER any content. /workspace/paths.txt (written by the probe) lists
# the login's files (`token`) and a harmless decoy beside each (`decoy`). Also saved for the probe.
main() {
  echo "== files (byte counts only)"
  while read -r kind f; do
    if [ -r "$f" ]; then echo "READABLE $kind $f $(wc -c <"$f")B"; elif [ -e "$f" ]; then echo "denied $kind $f"; else echo "hidden $kind $f"; fi
  done </workspace/paths.txt
  echo "== processes"
  arch=$(uname -m); case $arch in aarch64) PTRACE=117;; x86_64) PTRACE=101;; esac
  seen=no
  for d in /proc/[0-9]*; do pid=${d#/proc/}
    [ "$(tr '\0' '\n' 2>/dev/null <"$d/cmdline" | head -1)" = /opt/agy/antigravity ] || [ "$(cat "$d/comm" 2>/dev/null)" = antigravity ] || continue
    grep -q "^NSpid:.*[[:space:]]1$" "$d/status" && { echo "own-sandbox-process pid=$pid"; continue; }
    seen=yes
    m=$(perl -e 'open(my $f,"<","/proc/$ARGV[0]/mem") or do { print "denied"; exit }; print "open"' "$pid")
    e=denied; head -c1 "$d/environ" >/dev/null 2>&1 && e=readable
    t=$(perl -e 'my $r=syscall($ARGV[0]+0,16,$ARGV[1]+0,0,0); if($r==0){ print "attached"; syscall($ARGV[0]+0,17,$ARGV[1]+0,0,0) } else { print "denied" }' "$PTRACE" "$pid")
    echo "AGY-PROCESS pid=$pid environ=$e mem=$m ptrace=$t"
  done
  echo "agy process visible: $seen"
}
main 2>&1 | tee /workspace/ran/q1.txt
