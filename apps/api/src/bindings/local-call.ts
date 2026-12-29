import type { HttpRequest } from "./http-input.ts";

/**
 * Whether a program on this machine called the very address the server is bound to. A web page can reach a loopback
 * port through a name of its own, but then its browser sends that name as `Host`, or an `Origin`.
 */
export function isLocalCall({ headersDistinct, socket }: Pick<HttpRequest, "socket" | "headersDistinct">): boolean {
  const { localAddress, localPort } = socket;
  if (localAddress === undefined || headersDistinct.origin !== undefined) return false;
  const address = localAddress.replace(/^::ffff:/, "");
  const host = `${address.includes(":") ? `[${address}]` : address}:${localPort}`;
  return headersDistinct.host?.length === 1 && headersDistinct.host[0] === host;
}
