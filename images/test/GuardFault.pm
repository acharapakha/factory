package GuardFault;
# Makes the kernel's answers to sandbox-agy's guard fail, for sandbox.test.ts:
#   GUARD_FAULT=<fault> perl -I<this folder> -MGuardFault guard <program> [args]
# /proc and ptrace give these errors only in states a test cannot bring about, so the guard's own
# calls are replaced; the guard itself is the image's file, unchanged.
#   read    /proc/<pid>/status cannot be opened (EACCES)
#   resume  PTRACE_CONT fails (EIO)
#   absent  PTRACE_CONT says there is no such process (ESRCH), and its status cannot be opened
#   alive   PTRACE_CONT says there is no such process, though it is there
# In every one of them the wall clock stands still: the guard's time limit must not depend on it.
use strict;
use warnings;
use Errno qw(EACCES EIO ESRCH);

my $fault       = $ENV{GUARD_FAULT} // die "GUARD_FAULT is not set";
my $PTRACE_CONT = 7;
my %PTRACE      = (117 => 1, 101 => 1);
my $resumed     = 0;

BEGIN {
  no warnings 'once';
  *CORE::GLOBAL::time = sub () { 1_000_000_000 };
  *CORE::GLOBAL::open = sub (*;$@) {
    my $blind = $fault eq 'read' || ($fault eq 'absent' && $resumed);
    if ($blind && @_ == 3 && $_[2] =~ m{^/proc/\d+/status$}) { $! = EACCES; return }
    return CORE::open($_[0], $_[1], @_[ 2 .. $#_ ]);
  };
  *CORE::GLOBAL::syscall = sub ($@) {
    if ($fault ne 'read' && $PTRACE{ $_[0] } && $_[1] == $PTRACE_CONT) {
      $resumed = 1;
      $!       = $fault eq 'resume' ? EIO : ESRCH;
      return -1;
    }
    return &CORE::syscall(@_);
  };
}
1;
