# sandbox-codex (container profile requirements): sandbox-base plus the Codex CLI, pinned by version and integrity
# (package-lock.json; `npm ci` fails on any mismatch). The update check is off in the
# config.toml template the rewrite hook restores before every start.
ARG BASE=sandbox-base:local
FROM ${BASE}
USER root
COPY package.json package-lock.json /opt/codex/
RUN npm ci --prefix /opt/codex --omit=dev --no-audit --no-fund --ignore-scripts \
 && npm cache clean --force \
 && /opt/codex/node_modules/.bin/codex --version \
 && test -z "$(find / -xdev -type f -perm /6000)"
COPY harness/ /etc/factory/harness/
COPY --chmod=0755 codex /usr/local/bin/codex
RUN mv /usr/local/bin/sandbox-entry /usr/local/bin/sandbox-rewrite \
 && ln -s codex /usr/local/bin/sandbox-entry
CMD ["codex"]
USER 10001:10001
