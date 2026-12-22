# Sandbox base (container profile requirements): Node 26 slim, one non-root user, no setuid or setgid binaries.
# Nothing secret is ever copied in: credentials, homes and the CA bundle are mounted per run.
# Dependabot bumps this digest (docker ecosystem); it is the multi-arch index digest.
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

# git: the agent works in a git worktree. ca-certificates: the system bundle the run's
# combined bundle starts from. Then: drop the base image's `node` user (uid 1000 is the
# usual first user on a Linux host), add the sandbox user with a uid no host user has,
# and strip every setuid and setgid bit (su, mount, passwd, chsh, unix_chkpwd, ...).
# On Linux the mounted workspace belongs to the host's user, and Git refuses a repository of
# another user. So that one folder is allowed, in a file that only root can change.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git \
 && rm -rf /var/lib/apt/lists/* \
 && userdel --remove node \
 && groupadd --gid 10001 sandbox \
 && useradd --uid 10001 --gid 10001 --home-dir /home/sandbox --create-home --shell /bin/bash sandbox \
 && find / -xdev -type f -perm /6000 -exec chmod a-s {} + \
 && test -z "$(find / -xdev -type f -perm /6000)" \
 && mkdir -p /workspace /etc/factory/ca /etc/factory/harness \
 && chown sandbox:sandbox /workspace \
 && git config --system --add safe.directory /workspace

# The config rewrite hook: every process start goes through it (profile.json `entrypoint`).
COPY --chmod=0755 sandbox-entry /usr/local/bin/sandbox-entry

ENV HOME=/home/sandbox LANG=C.UTF-8
USER 10001:10001
WORKDIR /workspace
ENTRYPOINT ["/usr/local/bin/sandbox-entry"]
CMD ["bash"]
