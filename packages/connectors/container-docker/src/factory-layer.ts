export function factoryLayer(base: string, project: string, instructions = "") {
  return `FROM ${base} AS factory
FROM ${project}
USER 0:0
${instructions}
USER 0:0
SHELL ["/bin/sh", "-c"]
COPY --from=factory /usr/local/bin/sandbox-entry /usr/local/bin/sandbox-entry
COPY --from=factory /usr/local/bin/node /tmp/factory-node
COPY --from=factory /etc/ssl/certs/ca-certificates.crt /tmp/factory-ca
RUN set -eu; found=; \\
  while IFS=: read -r name pass uid gid info home shell; do \\
    if [ "$uid" = 10001 ] || [ "$name" = sandbox ]; then \\
      [ "$name:$uid:$gid:$home" = sandbox:10001:10001:/home/sandbox ] || { echo factory-uid-conflict; exit 1; }; \\
      found=yes; \\
    fi; \\
  done </etc/passwd; \\
  if [ -z "$found" ]; then echo 'sandbox:x:10001:10001::/home/sandbox:/bin/bash' >>/etc/passwd; fi; \\
  if grep '^sandbox:' /etc/group | grep -qv '^sandbox:[^:]*:10001:'; then echo factory-uid-conflict; exit 1; fi; \\
  grep -q '^sandbox:[^:]*:10001:' /etc/group || echo 'sandbox:x:10001:' >>/etc/group; \\
  mkdir -p /home/sandbox /workspace /etc/factory/ca /etc/factory/harness /etc/ssl/certs; \\
  chown 10001:10001 /workspace /home/sandbox; \\
  if ! command -v node >/dev/null; then cp /tmp/factory-node /usr/local/bin/node; \\
    command -v node >/dev/null || cp /tmp/factory-node /usr/bin/node; fi; \\
  if [ ! -s /etc/ssl/certs/ca-certificates.crt ]; then cp /tmp/factory-ca /etc/ssl/certs/ca-certificates.crt; fi; \\
  rm /tmp/factory-node /tmp/factory-ca; \\
  git config --system --add safe.directory /workspace || { echo factory-missing-git; exit 1; }; \\
  find / -xdev -type f -perm /6000 -exec chmod a-s {} +; \\
  test -z "$(find / -xdev -type f -perm /6000)"
ENV HOME=/home/sandbox LANG=C.UTF-8 NODE_COMPILE_CACHE=/tmp/node-compile-cache
USER 10001:10001
WORKDIR /workspace
RUN git --version || { echo factory-missing-git; exit 1; }; \\
  for tool in bash sh; do "$tool" -c true || { echo factory-missing-$tool; exit 1; }; done; \\
  node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)' || { echo factory-missing-node; exit 1; }
ENTRYPOINT ["/usr/local/bin/sandbox-entry"]
CMD ["bash"]`;
}
