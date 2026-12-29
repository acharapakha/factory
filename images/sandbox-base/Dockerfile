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

# pnpm, so that an agent can install a repository's packages: one program, without an install script. A repository
# that pins another version gets it from the registry. Bump: the version, and both sha512 values from dist.integrity
# (base64) of https://registry.npmjs.org/@pnpm%2fexe.linux-{x64,arm64}/<version>
ARG TARGETARCH
ARG PNPM_VERSION=12.30.1
ARG PNPM_SHA512_AMD64=58c3f0230b0a7b1eddd721dc26df9c6da0d5ddc82a1b6ea455fdfed03e2593451b8dd3f08b63a94e1da58fb5da782f722ef718e329b0c0368ae8ff932eb3f969
ARG PNPM_SHA512_ARM64=dd28802b2e83e3e16cee3cb7c4d21d2f56edd4083d0c3f0ae45181844579a2e3195c9f1705c04476a66b772a70a14debe7c9bf9ddf6acbda5191a3309daa5e46
RUN case "$TARGETARCH" in \
      amd64) name=exe.linux-x64; sum=$PNPM_SHA512_AMD64 ;; \
      arm64) name=exe.linux-arm64; sum=$PNPM_SHA512_ARM64 ;; \
      *) echo "unsupported arch: $TARGETARCH" >&2; exit 1 ;; \
    esac \
 && node -e 'fetch(process.argv[1]).then(async r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); process.stdout.write(Buffer.from(await r.arrayBuffer())); })' \
      "https://registry.npmjs.org/@pnpm/${name}/-/${name}-${PNPM_VERSION}.tgz" > /tmp/pnpm.tgz \
 && echo "$sum  /tmp/pnpm.tgz" | sha512sum -c - \
 && tar -xzf /tmp/pnpm.tgz -C /usr/local/bin --strip-components=1 --no-same-owner package/pnpm \
 && rm /tmp/pnpm.tgz \
 && pnpm --version

# Tests start the same Node programs again and again. Node then compiles each only once. /tmp is a tmpfs of each
# container, so no sandbox gets compiled code from another.
ENV HOME=/home/sandbox LANG=C.UTF-8 NODE_COMPILE_CACHE=/tmp/node-compile-cache
USER 10001:10001
WORKDIR /workspace
ENTRYPOINT ["/usr/local/bin/sandbox-entry"]
CMD ["bash"]
