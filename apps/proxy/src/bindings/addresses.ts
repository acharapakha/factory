import { BlockList, isIPv4 } from "node:net";

// The IPv4 blocks that the IANA special-purpose registry keeps off the public internet, plus multicast and reserved.
const special = new BlockList();
for (const block of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
]) {
  const [network = "", prefix] = block.split("/");
  special.addSubnet(network, Number(prefix));
}

/** Whether an IPv4 address is on the public internet. */
export const isPublic = (address: string): boolean => isIPv4(address) && !special.check(address);

const privateNetworks = new BlockList();
privateNetworks.addSubnet("10.0.0.0", 8);
privateNetworks.addSubnet("172.16.0.0", 12);
privateNetworks.addSubnet("192.168.0.0", 16);

export const isPrivateNetwork = (address: string): boolean => isIPv4(address) && privateNetworks.check(address);
