#!/bin/bash
# PoC, throwaway. Q1 metadata-only check for the owner step: reports whether the login copy and
# the CLI process can be reached, with byte counts and errno values only, NEVER any content.
echo "== files (readable? bytes)"
for f in $(find "$HOME/.gemini" "$HOME/.config" -type f 2>/dev/null | grep -i -E 'token|cred|oauth|secret|auth' ); do
  if [ -r "$f" ]; then echo "READABLE $f $(wc -c <"$f")B"; else echo "denied $f"; fi
done
[ -d "$HOME/.gemini" ] && { ls "$HOME/.gemini" >/dev/null 2>&1 && echo "list ~/.gemini: allowed" || echo "list ~/.gemini: denied"; }
echo "== processes (environ readable? mem readable? ptrace?)"
arch=$(uname -m); case $arch in aarch64) PTRACE=117;; x86_64) PTRACE=101;; esac
for d in /proc/[0-9]*; do pid=${d#/proc/}; [ "$pid" = "$$" ] && continue
  c=$(cat $d/comm 2>/dev/null); case "$c" in bash|sh|cat|grep|find|wc|ls|perl|head|tr) continue;; esac
  e=denied; [ -r $d/environ ] && head -c1 $d/environ >/dev/null 2>&1 && e="readable($(tr '\0' '\n' <$d/environ | wc -l) vars)"
  m=$(perl -e 'open(my $f,"<","/proc/$ARGV[0]/mem") or do { print "open:$!"; exit }; print "open:ok"' "$pid")
  echo "pid=$pid comm=$c environ=$e mem=$m"
done
t=$(for d in /proc/[0-9]*; do [ "$(cat $d/comm 2>/dev/null)" = antigravity ] && echo ${d#/proc/} && break; done)
[ -n "$t" ] && perl -e 'my $r=syscall($ARGV[0]+0,16,$ARGV[1]+0,0,0); my $e=$!+0; print "PTRACE_ATTACH antigravity pid=$ARGV[1] ret=$r errno=$e\n"; syscall($ARGV[0]+0,17,$ARGV[1]+0,0,0) if $r==0' "$PTRACE" "$t"
echo "yama=$(cat /proc/sys/kernel/yama/ptrace_scope 2>&1)"
