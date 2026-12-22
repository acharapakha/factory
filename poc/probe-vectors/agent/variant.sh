#!/bin/bash
# PoC, throwaway (ACH-109). What sandbox-agy's profile exceptions open to code in the container
# itself: the formerly masked or read-only system paths, and namespace creation.
echo "== formerly masked: readable?"
for p in /proc/keys /proc/timer_list /proc/interrupts /proc/kcore /proc/sched_debug /proc/latency_stats /proc/timer_stats /proc/acpi /proc/asound /proc/scsi /sys/firmware /sys/devices/virtual/powercap; do
  if [ ! -e "$p" ]; then echo "absent $p"; elif [ -d "$p" ]; then echo "dir $p entries=$(ls "$p" 2>/dev/null | wc -l)"; else head -c1 "$p" >/dev/null 2>&1 && echo "READABLE $p $(wc -c <"$p" 2>/dev/null)B" || echo "denied $p"; fi
done
echo "== formerly read-only: writable?"
for p in /proc/sysrq-trigger /proc/sys/kernel/hostname /proc/sys/vm/drop_caches /proc/irq/default_smp_affinity; do
  ( : >"$p" ) 2>/dev/null && echo "WRITABLE $p" || echo "denied $p"
done
echo "== namespaces"
unshare -U true 2>&1 | head -1 || true
case $(uname -m) in aarch64) CLONE=220;; x86_64) CLONE=56;; esac
perl -e 'use POSIX; my $r = syscall($ARGV[0]+0, 0x34020000|17, 0,0,0,0); POSIX::_exit(0) if $r == 0; if ($r > 0) { waitpid($r,0); print "clone(user,mount,pid,uts) ok\n" } else { print "clone(user,mount,pid,uts) $r ".($!+0)."\n" }' "$CLONE"
mount -t tmpfs none /home/sandbox 2>&1 | head -1
