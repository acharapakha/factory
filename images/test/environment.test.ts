import { expect, it } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { buildEnvironment, dockerRuntime } from "../../packages/connectors/container-docker/src/index.ts";
import type { ContainerRuntimeResult } from "../../packages/ports/src/container-runtime/index.ts";

const node = "node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e";
const python = "python:3.13-trixie@sha256:c755b9da2bbf247d2ee0b9ea65436657f28b6e16fe086a8f5a3db99eea1d46de";
const maven = "maven:3.9-eclipse-temurin-21@sha256:99e61abcff91a9b1333463bd8451fb18495d6eba9250ac66a338b518f8278320";
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();
function value<T>(answer: ContainerRuntimeResult<T>) {
  if (!answer.ok) throw Error(JSON.stringify(answer.error));
  return answer.value;
}

const java = `FROM ${node} AS runtime
FROM ${maven}
COPY --from=runtime /usr/lib/*-linux-gnu/libatomic.so.1* /usr/local/lib/
RUN ldconfig
WORKDIR /sample
COPY pom.xml .
COPY TestSum.java src/test/java/
RUN p=\${HTTPS_PROXY#http://} && a=\${p#*@} && \\
 echo "<settings><proxies><proxy><id>build</id><active>true</active><protocol>http</protocol><host>\${a%:*}</host><port>\${a#*:}</port><username>\${p%%:*}</username><password></password></proxy></proxies></settings>" >/tmp/settings.xml && \\
 mvn -B -ntp -s /tmp/settings.xml -Dmaven.repo.local=/opt/m2 test && rm /tmp/settings.xml && rm -rf target`;

const probe = `import os, socket, http.client, base64, urllib.parse, sys
for host in ["host.docker.internal", "172.17.0.1", "192.168.65.2", *sys.argv[2:]]:
    try: socket.create_connection((host, int(sys.argv[1])), 2)
    except OSError: continue
    raise Exception("reached host")
p = urllib.parse.urlparse(os.environ["HTTPS_PROXY"])
conn = http.client.HTTPConnection(p.hostname, p.port, timeout=30)
auth = base64.b64encode((p.username + ":").encode()).decode()
conn.request("CONNECT", "192.168.1.1:443", headers={"Proxy-Authorization":"Basic " + auth})
assert conn.getresponse().status == 403`;

const available = spawnSync("docker", ["info"]).status === 0;
// Why: only real builds show whether package downloads stay on the proxy and tests still run offline.
it.skipIf(!available && !process.env.CI)(
  "builds isolated Java and Python sandboxes",
  async () => {
    if (!available) throw Error("The images job requires a running Docker daemon.");
    const base = docker(
      "image",
      "inspect",
      "--format",
      "{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}",
      "sandbox-base:local",
    );
    if (!base)
      throw Error("Enable Docker's containerd image store and rebuild sandbox-base:local for a repository digest.");
    const root = mkdtempSync(join(tmpdir(), "build-live-"));
    const repository = join(root, "repo");
    const settings = join(root, "settings");
    const cache = join(root, "cache");
    mkdirSync(repository);
    mkdirSync(settings);
    chmodSync(settings, 0o755); // The mounted directory must be readable by the proxy (uid 10002).
    const write = (path: string, data: string) => writeFileSync(join(repository, path), data);
    const instanceId = randomUUID();
    const token = randomUUID();
    const runtime = (image: string) =>
      value(
        dockerRuntime({
          instanceId,
          dataRoot: root,
          profileDir: join(import.meta.dirname, "../sandbox-base"),
          imagePolicy: { mode: "manifest", approvedDigests: { "sandbox-base": [image] } },
        }),
      );
    const projectId = "sample",
      runId = randomUUID();
    const cleanup: string[][] = [];
    let reached = false;
    const server = createServer((socket) => {
      reached = true;
      socket.destroy();
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
      const address = server.address();
      if (!address || typeof address === "string") throw Error("Missing host listener");
      const proxy = docker(
        ...["run", "-d", "--user", "10002:10002", "--read-only", "--cap-drop", "ALL"],
        ...["--security-opt", "no-new-privileges", "--sysctl", "net.ipv4.ip_forward=0"],
        ...["-v", `${join(import.meta.dirname, "../../apps/proxy")}:/app:ro`, "-v", `${settings}:/settings:ro`],
        ...["-e", "FACTORY_PROXY_SETTINGS=/settings", node, "node", "/app/src/main.ts"],
      );
      cleanup.push(["rm", "-f", proxy]);
      async function wait(line: string) {
        for (const end = Date.now() + 30_000; Date.now() < end; ) {
          if (docker("logs", proxy).includes(line)) return;
          await pause(100);
        }
        throw Error(docker("logs", proxy));
      }
      await wait('"ready":true');
      const { id: networkId } = value(
        await runtime(base).createNetwork({
          operationId: "network",
          scope: { kind: "sandbox-network", projectId, runId },
        }),
      );
      cleanup.unshift(["network", "rm", networkId]);
      docker("network", "connect", networkId, proxy);
      const name = docker("network", "inspect", "-f", "{{.Name}}", networkId);
      const proxyAddress = docker("inspect", "-f", `{{(index .NetworkSettings.Networks "${name}").IPAddress}}`, proxy);
      const hosts = ["repo.maven.apache.org", "pypi.org", "files.pythonhosted.org"];
      const tokenSha256 = createHash("sha256").update(token).digest("hex");
      writeFileSync(
        join(settings, "settings.json"),
        JSON.stringify({ version: 1, runs: [{ tokenSha256, proxyAddress, hosts }] }),
      );
      chmodSync(join(settings, "settings.json"), 0o644);
      await wait('"settings":"applied"');
      const url = `http://${token}:@${proxyAddress}:8080`;
      const network = {
        name,
        env: { HTTP_PROXY: url, HTTPS_PROXY: url, http_proxy: url, https_proxy: url, NO_PROXY: "localhost" },
      };
      const addresses = Object.values(networkInterfaces())
        .flat()
        .flatMap((n) => (n && !n.internal && n.family === "IPv4" ? [n.address] : []));
      write("probe.py", probe);
      write(".devcontainer.json", '{ "build": {"dockerfile":"Pythonfile"} }');
      write(
        "Pythonfile",
        `FROM ${python}
LABEL sample=python
WORKDIR /sample
COPY probe.py test_sum.py ./
RUN python probe.py ${address.port} ${proxyAddress.replace(/\.\d+$/, ".1")} ${addresses.join(" ")} && pip install --no-cache-dir pytest==8.4.2`,
      );
      write("test_sum.py", "def test_sum(): assert 1+1 == 2");
      write("Dockerfile", java);
      write(
        "pom.xml",
        `<project><modelVersion>4.0.0</modelVersion><groupId>sample</groupId><artifactId>sum</artifactId><version>1</version>
 <properties><maven.compiler.release>17</maven.compiler.release></properties>
 <dependencies><dependency><groupId>junit</groupId><artifactId>junit</artifactId><version>4.13.2</version><scope>test</scope></dependency></dependencies></project>`,
      );
      write(
        "TestSum.java",
        "public class TestSum { @org.junit.Test public void sum(){ org.junit.Assert.assertEquals(2, 1+1); } }",
      );
      for (const [choice, file, command, failure] of [
        [{ devcontainer: ".devcontainer.json" }, "test_sum.py", "pytest -q", "1 failed"],
        [
          { dockerfile: "Dockerfile" },
          "src/test/java/TestSum.java",
          "mvn -o -B -Dmaven.repo.local=/opt/m2 test",
          "Failures: 1",
        ],
      ] as const) {
        const result = await buildEnvironment({ base, repository, cache, network, choice });
        if ("sentence" in result) throw Error(`${result.sentence}\n${result.lines.join("\n")}`);
        const { image } = result;
        cleanup.push(["image", "rm", image]);
        expect(docker("history", "--no-trunc", image) + docker("image", "inspect", image)).not.toContain(token);
        const box = value(
          await runtime(image).createSandbox({
            image,
            scope: { kind: "sandbox", projectId, runId, assignmentId: file.split("/")[0] ?? "sample" },
            networkId,
            operationId: "create",
            workspace: "none",
            temporaryHome: true,
            env: {},
            profileClass: "sandbox-base",
            provider: "claude",
          }),
        );
        cleanup.push(["rm", "-f", box.id]);
        for (const broken of [false, true]) {
          const script = `set -e; cp -R /sample /tmp/project; cd /tmp/project; ${broken ? `sed -i s/1+1/1+2/ ${file};` : ""} ${command}`;
          const run = spawnSync(
            "docker",
            [
              ...["run", "--rm", "--network", "none", "--user", "10001:10001", "--read-only"],
              ...["--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--tmpfs", "/tmp"],
              ...[image, "bash", "-c", script],
            ],
            { encoding: "utf8" },
          );
          const log = run.stdout + run.stderr;
          expect(run.status, log).toBe(broken ? 1 : 0);
          if (broken) expect(log).toContain(failure);
        }
      }
      expect(reached).toBe(false);
    } finally {
      server.close();
      const failed = cleanup.reverse().filter((args) => spawnSync("docker", args).status !== 0);
      rmSync(root, { recursive: true, force: true });
      expect(failed).toEqual([]);
    }
  },
  600_000,
);
