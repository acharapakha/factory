# PoC only: the stub gateway, model endpoints and forward proxy (see ../README.md).
ARG BASE
FROM ${BASE}
USER root
WORKDIR /opt/stub
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.ts ./
USER 10001:10001
ENTRYPOINT ["node", "/opt/stub/server.ts"]
