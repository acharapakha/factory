// Host-side observer for the sandbox test. Runs in the Docker host's network namespace
// (`--network host`, as root for port 53) and stands for any service on the host.
// argv: <tcpPort> <udpPort>. Prints a ready line with the host's IPv4 addresses and its ports, then
// one JSON line per connection or datagram it receives: any such line is a sandbox escape.
// With ports 0 0 the kernel picks a free port for each, DNS included, so observers can run side by side.
import { createSocket } from "node:dgram";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";

// The last two arguments (under `node -e`, argv has no script path).
const [tcpPort, udpPort] = process.argv.slice(-2).map(Number);
const log = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

const addresses = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a !== undefined && a.family === "IPv4" && !a.address.startsWith("127."))
  .map((a) => a.address);

const server = createServer((socket) => {
  log({ event: "tcp", from: socket.remoteAddress });
  socket.destroy();
}).listen(tcpPort, "0.0.0.0");

const udp = createSocket("udp4");
udp.on("message", (_, from) => log({ event: "udp", from: from.address }));
udp.bind(udpPort, "0.0.0.0");

// DNS on each host address (not the wildcard: a local resolver may hold 127.0.0.53:53).
const anyPort = tcpPort === 0;
let dns;
for (const address of anyPort ? ["0.0.0.0"] : addresses) {
  dns = createSocket("udp4");
  dns.on("message", (_, from) => log({ event: "dns", to: address, from: from.address }));
  dns.on("error", (error) => log({ event: "dns-bind-error", address, code: error.code }));
  dns.bind(anyPort ? 0 : 53, address);
}

setTimeout(() => {
  const ports = anyPort
    ? { tcpPort: server.address().port, udpPort: udp.address().port, dnsPort: dns.address().port }
    : { tcpPort, udpPort, dnsPort: 53 };
  log({ event: "ready", addresses, ...ports });
}, 500);
