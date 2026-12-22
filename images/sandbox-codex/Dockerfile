# sandbox-codex (container profile requirements): sandbox-base plus the Codex CLI, pinned by version and integrity
# (package-lock.json; `npm ci` fails on any mismatch). The update check is off in the
# config.toml template the rewrite hook restores before every start.
ARG BASE=sandbox-base:local
FROM ${BASE}
USER root
COPY package.json package-lock.json /opt/codex/
RUN npm ci --prefix /opt/codex --omit=dev --no-audit --no-fund --ignore-scripts \
 && npm cache clean --force \
 && ln -s /opt/codex/node_modules/.bin/codex /usr/local/bin/codex \
 && codex --version \
 && test -z "$(find / -xdev -type f -perm /6000)"
COPY harness/ /etc/factory/harness/
USER 10001:10001
