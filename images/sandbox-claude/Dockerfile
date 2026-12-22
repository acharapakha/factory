# sandbox-claude (P04 §7): sandbox-base plus the Claude Code CLI, pinned by version and
# integrity (package-lock.json; `npm ci` fails on any mismatch), auto-update off.
ARG BASE=sandbox-base:local
FROM ${BASE}
USER root
COPY package.json package-lock.json /opt/claude-code/
# The postinstall step links the platform binary; the install tree stays root-owned and
# the root filesystem is read-only at run time, so the CLI cannot replace itself either.
RUN npm ci --prefix /opt/claude-code --omit=dev --no-audit --no-fund \
 && npm cache clean --force \
 && ln -s /opt/claude-code/node_modules/.bin/claude /usr/local/bin/claude \
 && claude --version
COPY harness/ /etc/factory/harness/
ENV DISABLE_AUTOUPDATER=1
USER 10001:10001
