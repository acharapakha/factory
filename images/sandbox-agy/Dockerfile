# sandbox-agy (container profile requirements): sandbox-base plus the Antigravity CLI (agy), pinned by version and
# by the sha512 the vendor's update manifest publishes per platform; auto-update off with
# the variable the Homebrew cask's wrapper sets. Bump: read
# https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_{amd64,arm64}.json
ARG BASE=sandbox-base:local
FROM ${BASE}
ARG AGY_VERSION=1.6.1-5833254750781440
ARG AGY_SHA512_AMD64=30b9f46b8d3574f6b264ea4599d98ef026e32b46e0bcb1605221d8e2796968adf7ab5e5fafefde73719bca5fc3cc481fdc2716061d0463c76961533e3ebcf2c0
ARG AGY_SHA512_ARM64=285b61051acd1d6ff45caf837e7ec8c967fd19ebaae3f9f497f1e1518d90c7eed0cff59a5d210d59f52488655868e405f4fef4cd3d9c9908cd7288edf75cd474
ARG TARGETARCH
USER root
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
RUN case "$TARGETARCH" in \
      amd64) dir=linux-x64; file=cli_linux_x64.tar.gz; sum=$AGY_SHA512_AMD64 ;; \
      arm64) dir=linux-arm; file=cli_linux_arm64.tar.gz; sum=$AGY_SHA512_ARM64 ;; \
      *) echo "unsupported arch: $TARGETARCH" >&2; exit 1 ;; \
    esac \
 && node -e 'fetch(process.argv[1]).then(async r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); process.stdout.write(Buffer.from(await r.arrayBuffer())); })' \
      "https://storage.googleapis.com/antigravity-public/antigravity-cli/${AGY_VERSION}/${dir}/${file}" > /tmp/agy.tar.gz \
 && echo "${sum}  /tmp/agy.tar.gz" | sha512sum -c - \
 && mkdir -p /opt/agy \
 && tar -xzf /tmp/agy.tar.gz -C /opt/agy \
 && rm /tmp/agy.tar.gz \
 && chown -R root:root /opt/agy \
 && find /opt/agy -type f -perm /6000 -exec chmod a-s {} + \
 && AGY_CLI_DISABLE_AUTO_UPDATE=true /opt/agy/antigravity --version \
 && test -z "$(find / -xdev -type f -perm /6000)"
COPY harness/ /etc/factory/harness/
# agy fails open when its terminal sandbox cannot start; the wrapper checks with the kernel that it
# can before agy starts, and the guard stops agy when a process runs outside it (see the files).
COPY --chmod=0755 agy /usr/local/bin/agy
COPY --chmod=0755 guard /usr/local/lib/sandbox-agy/guard
ENV AGY_CLI_DISABLE_AUTO_UPDATE=true
USER 10001:10001
