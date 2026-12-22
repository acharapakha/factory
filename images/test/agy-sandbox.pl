# Two ways to reach the end of agy's sandbox setup without a login, for sandbox.test.ts.
#   perl agy-sandbox.pl real              agy's own sandbox server (its binary, started the way agy
#                                         starts it) sets up a sandbox for a command; prints what
#                                         the kernel says about it before and after
#   perl agy-sandbox.pl stand-in <step> <command...>
#                                         the same setup made here, leaving out <step> ("none":
#                                         nothing; "old-root-gone": the container's root is also
#                                         kept, at /old; "new-root": the root is a folder of the
#                                         container's own /tmp; "net": no network namespace), then
#                                         the command runs in it
#   perl agy-sandbox.pl <untraced|ordinary> <command...>
#                                         the command runs in a child, in no sandbox; the kernel
#                                         attaches no tracer to an untraced one
# The steps and their arguments are agy 1.6.1's, from strace.
use strict;
use warnings;
use Fcntl  ();
use POSIX  ();
use Socket qw(AF_UNIX SOCK_STREAM PF_UNSPEC);

my $AGY = '/opt/agy/antigravity';
my %NR;
@NR{qw(clone mount umount2 pivot_root prctl capset seccomp mount_setattr)} =
    (POSIX::uname())[4] eq 'aarch64' ? (220, 40, 39, 41, 167, 91, 277, 442) : (56, 165, 166, 155, 157, 126, 317, 442);
my $NEW_NAMESPACES = 0x74020000;    # user, mount, PID, UTS and network: the set of agy's sandbox for a command
my $zero = 0;

# Runs $child in the new namespaces, with this uid mapped to itself, as agy maps it.
sub in_namespaces {
  my ($child, $namespaces) = (@_, $NEW_NAMESPACES);
  my ($uid, $gid) = ($<, (split / /, $()[0]);
  pipe(my $go_r, my $go_w) or die "pipe: $!";
  my $pid = syscall($NR{clone}, $namespaces | POSIX::SIGCHLD, $zero, $zero, $zero, $zero);
  die "clone: $!" if $pid < 0;
  if ($pid == 0) {
    close $go_w;
    sysread $go_r, my $byte, 1;
    $child->();
    POSIX::_exit(125);
  }
  for (['setgroups', 'deny'], ['uid_map', "$uid $uid 1"], ['gid_map', "$gid $gid 1"]) {
    open my $fh, '>', "/proc/$pid/$_->[0]" or die "$_->[0]: $!";
    syswrite $fh, $_->[1] or die "$_->[0]: $!";
  }
  syswrite $go_w, 'g';
  return $pid;
}

sub check { my ($what, $result) = @_; return if $result == 0; print STDERR "$what: $!\n"; POSIX::_exit(124) }

sub mnt {
  my ($source, $target, $type, $flags) = @_;
  check("mount $target", syscall($NR{mount}, $source, $target, $type // $zero, $flags, $zero));
}

sub stand_in {
  my ($without, @command) = @_;
  my $root = '/dev/shm/setup/root';
  my $do_net = $without ne 'net';
  my $pid  = in_namespaces(sub {
    my $do = sub { $_[0] ne $without };
    if ($do->('root')) {
      mnt('none',  '/',        undef,   0x44000);
      mnt('tmpfs', '/dev/shm', 'tmpfs', 0);
      mkdir $_ for '/dev/shm/setup', $root;
      if ($do->('new-root')) { mnt('tmpfs', $root, 'tmpfs', 0) }
      else                   { mkdir '/tmp/root'; mnt('/tmp/root', $root, undef, 0x45000) }
      mkdir "$root/$_" for qw(proc usr lib tmp);
      mnt('proc', "$root/proc", 'proc', 0xe);
      my $rdonly = pack 'Q4', 1, 0, 0, 0;
      for my $path (qw(usr lib tmp)) {
        my $target = "$root/$path";
        mnt("/$path", $target, undef, 0x45000);
        check("mount_setattr $target", syscall($NR{mount_setattr}, -100, $target, 0x8100, $rdonly, 32));
      }
      if (-d '/lib64') { mkdir "$root/lib64"; mnt('/lib64', "$root/lib64", undef, 0x45000) }
      if ($without eq 'old-root-gone') { mkdir "$root/old"; mnt('/', "$root/old", undef, 0x45000) }
      # (A remount may not drop the options /tmp has in the container; mount_setattr only adds one.)
      if (!$do->('new-root')) { check('mount_setattr /', syscall($NR{mount_setattr}, -100, $root, 0x8100, $rdonly, 32)) }
      elsif ($do->('read-only')) { mnt('none', $root, undef, 0x1021) }
      if ($do->('pivot')) {
        check('pivot_root', syscall($NR{pivot_root}, $root, $root));
        my $old = '/';
        check('umount2', syscall($NR{umount2}, $old, 2)) if $do->('detach');
        chdir '/';
      }
    }
    if ($do->('caps')) {
      syscall($NR{prctl}, 24, $_, $zero, $zero, $zero) for 0 .. 63;    # PR_CAPBSET_DROP
      my ($header, $none) = (pack('LL', 0x20080522, 0), pack('L6', (0) x 6));
      check('capset', syscall($NR{capset}, $header, $none));
    }
    if ($do->('seccomp')) {    # a filter that allows everything: agy's own is loaded last, too
      my $filter = pack 'SCCL', 0x06, 0, 0, 0x7fff0000;
      my $prog   = pack 'Sx6P', 1, $filter;
      check('seccomp', syscall($NR{seccomp}, 1, $zero, $prog));
    }
    { exec { $command[0] } @command }
    print STDERR "exec $command[0]: $!\n";
  }, $do_net ? () : 0x34020000);
  waitpid $pid, 0;
  exit($? >> 8 || $? & 127);
}

# One line per fact: what the kernel says about a process.
sub facts {
  my ($name, $pid) = @_;
  my $say = sub { print "$name $_[0]: $_[1]\n" };
  $say->("own $_ namespace", (readlink "/proc/$pid/ns/$_") eq (readlink "/proc/self/ns/$_") ? 'no' : 'yes')
      for qw(user mnt pid uts net);
  open my $fh, '<', "/proc/$pid/status" or die "status: $!";
  my $status = do { local $/; <$fh> };
  $say->($_, $status =~ /^$_:\s*(\S+)/m ? $1 : 'absent') for qw(CapInh CapPrm CapEff CapBnd CapAmb Seccomp_filters);
  open $fh, '<', "/proc/$pid/mountinfo" or die "mountinfo: $!";
  while (<$fh>) {
    my @f = split ' ';
    my ($type) = / - (\S+)/;
    $say->('root', "$type " . (split /,/, $f[5])[0]) if $f[4] eq '/';
  }
}

# Runs the command in a child, in no sandbox: an ordinary one, or one with CLONE_UNTRACED.
sub child {
  my ($flag, @command) = @_;
  my $pid = syscall($NR{clone}, $flag | POSIX::SIGCHLD, $zero, $zero, $zero, $zero);
  die "clone: $!\n" if $pid < 0;
  if ($pid == 0) { exec { $command[0] } @command }
  waitpid $pid, 0;
  exit($? >> 8);
}

sub real {
  my @deny  = qw(clone3 setns pivot_root mount umount2 move_mount unshare);
  my @rules = (
    (map { [ $_, 2 ] } grep { -e } qw(/usr /lib /lib64 /bin /opt /etc /home)),    # read-only
    (map { [ $_, 3 ] } qw(/dev /tmp /workspace)),                 # read-write
    [ '/home/sandbox', 0 ],                                       # hidden
  );
  my $rules  = join ',', map { qq({"Path":"$_->[0]","Perm":$_->[1]}) } @rules;
  my $config = '{"Args":["/bin/true"],"Uid":' . $< . ',"Gid":' . (split / /, $()[0]
      . qq(,"Rules":[$rules],"Cert":null,"JavaTrustStore":null,"ExposeListeners":false,"Linux":)
      . '{"namespaces":["user","mount","pid","uts","net"],"hostname":"sandbox","denySyscalls":['
      . join(',', map { qq("$_") } @deny) . ']}}';
  open my $file, '+>', '/tmp/agy-sandbox.json' or die "config: $!";
  syswrite $file, $config;
  sysseek $file, 0, 0;
  socketpair(my $ours, my $theirs, AF_UNIX, SOCK_STREAM, PF_UNSPEC) or die "socketpair: $!";
  facts('container', $$);
  my $pid = in_namespaces(sub {
    POSIX::dup2(fileno $theirs, 0);    # agy serves the sandbox on stdin and reads its config on fd 3
    POSIX::dup2(fileno $file,   3);
    fcntl($file, Fcntl::F_SETFD, 0);    # in case it is fd 3 already, where dup2 does nothing
    # agy keeps these five capabilities across its exec: setgid setuid setpcap net_admin sys_admin
    my @keep = (6, 7, 8, 12, 21);
    my $keep = 0;
    $keep |= 1 << $_ for @keep;
    my ($header, $caps) = (pack('LL', 0x20080522, 0), pack('L6', ~0 & 0xffffffff, ~0 & 0xffffffff, $keep, 0x1ff, 0x1ff, 0));
    check('capset', syscall($NR{capset}, $header, $caps));
    check('ambient', syscall($NR{prctl}, 47, 2, $_, $zero, $zero)) for @keep;
    $ENV{_EXEBOX_SBOXSERVE} = 1;
    exec {$AGY} $AGY;
  });
  # Done when its own seccomp filter is on (its last step), or when it exits.
  my $filters = sub { open my $fh, '<', "/proc/$_[0]/status" or return -1; local $/; <$fh> =~ /^Seccomp_filters:\s*(\d+)/m ? $1 : -1 };
  my $ended = 0;
  for (1 .. 150) {
    last if $filters->($pid) > $filters->($$) || ($ended = waitpid($pid, POSIX::WNOHANG) != 0);
    select undef, undef, undef, 0.1;
  }
  return print "sandbox: agy's setup failed, exit " . ($? >> 8) . "\n" if $ended;
  facts('sandbox', $pid);
  kill 'KILL', $pid;
  waitpid $pid, 0;
}

my ($mode, @rest) = @ARGV;
$| = 1;
$mode eq 'real' ? real() : $mode eq 'untraced' ? child(0x800000, @rest) : $mode eq 'ordinary' ? child(0, @rest) : stand_in(@rest);
