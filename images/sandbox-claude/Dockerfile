# sandbox-claude (container profile requirements): sandbox-base plus the Claude Code CLI, pinned by version and
# integrity (package-lock.json; `npm ci` fails on any mismatch), auto-update off.
ARG BASE=sandbox-base:local
FROM ${BASE}
USER root
COPY package.json package-lock.json /opt/claude-code/
# The postinstall step links the platform binary; the install tree stays root-owned and
# the root filesystem is read-only at run time, so the CLI cannot replace itself either.
RUN npm ci --prefix /opt/claude-code --omit=dev --no-audit --no-fund \
 && npm cache clean --force \
 && /opt/claude-code/node_modules/.bin/claude --version \
 && test -z "$(find / -xdev -type f -perm /6000)"
COPY harness/ /etc/factory/harness/
# Managed config, read-only at run time (vector 5, a poisoned resume): the MCP config is
# exclusive, so servers in ~/.claude.json, a workspace .mcp.json or --mcp-config never load;
# the settings turn every hook off. The wrapper loads no other settings file.
COPY managed/managed-mcp.json managed/managed-settings.json /etc/claude-code/
COPY --chmod=0755 claude /usr/local/bin/claude
RUN mv /usr/local/bin/sandbox-entry /usr/local/bin/sandbox-rewrite \
 && ln -s claude /usr/local/bin/sandbox-entry
CMD ["claude"]
ENV DISABLE_AUTOUPDATER=1
USER 10001:10001
