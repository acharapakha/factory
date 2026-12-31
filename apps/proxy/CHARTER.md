---
kind: app
name: proxy
purpose: Forward each run's requests only to the hosts its settings allow.
imports: []
external: []
---

# proxy (app)

Purpose: Forward each run's requests only to the hosts its settings allow.

## Boundary

One forward proxy serves all runs.
It accepts `CONNECT <host>:443` and passes the TLS connection on unopened, so a client sees the real certificate and needs no certificate setting.
Only runs with `"hosts": "any"` may also send plain HTTP requests to absolute URLs of the form `http://<host>[:80]/path`.
The caller supplies each run's hosts, token digest and proxy address in the settings.

Before opening an outside connection, the proxy checks the following conditions in order.

1. The request has the run's token and arrived at its proxy address from the same network.
   On the host all runs share the loopback address, so only the token distinguishes them.
2. The target is a valid DNS name on port 443 for CONNECT or port 80 for plain HTTP.
   The name must match a list entry exactly unless the run specifies `"hosts": "any"`.
3. Every IPv4 address returned for the host is public.
   When running directly on the host, the proxy also checks the computer's interfaces on each request and refuses any address of its own as `private_address`.
   The proxy connects directly to a checked address without a second lookup.
4. For CONNECT, the server name in the TLS greeting is the requested host.
   A greeting without a name, with two names or with an encrypted part is refused.

Each plain HTTP request gets a fresh lookup and its own upstream connection.
The proxy sets `Host` from the URL and removes hop-by-hop headers, including `Proxy-Authorization` and headers named by `Connection`.
It returns redirects to the client, so a client following one must pass the checks again.
Anyone on the path to the host can read or change plain HTTP traffic.

Ordinary CONNECT keeps TLS opaque.
For a run with an `npmRegistry` grant, the reserved URL `http://npm.proxy.invalid/` accepts authenticated GETs for npm packuments and archives.
The proxy authenticates the run as usual, then makes its own HTTPS request to the fixed registry URL on port 443.
It pins the connection to a checked DNS result and verifies the registry's certificate.
A private grant requires all results to be RFC 1918 IPv4 addresses outside sandbox subnets and distinct from the proxy's own addresses.
The grant does not apply to CONNECT or any other destination.
The proxy creates the upstream headers, reads a Bearer token from the named file in `npm-credentials/` alongside the settings files, and sends it only inside the verified TLS connection.
The credential directory lives on the owner-controlled mount outside every sandbox.
The proxy rejects redirects and responses with a different archive origin or path prefix, rewrites same-registry archive links and discards upstream response headers.
It checks response bytes for a reflected token.
The configured registry is trusted with both the token and the returned package content.

An allowed host can receive data from the agent, and a host behind a shared front end could be asked for another site inside the connection.
List only hosts that you would trust with the run's files.
Use `"hosts": "any"` only if the run may send those files to any public host.

The proxy refuses other ports, addresses in place of names, name patterns and hosts with only an IPv6 address.
It serves at most eight npm downloads at a time, admits up to 64 additional downloads to a queue in arrival order, and limits each packument to 4 MiB.
Each proxy address admits up to 256 connections across both protocols and refuses more with `too_many`.

## Interface

`pnpm start` listens on port 8080 of every address by default.
To run directly on the host, set `FACTORY_PROXY_PORT` to a decimal integer from 0 through 65535.
With 0 the system chooses a free port.
The proxy then listens only on `127.0.0.1` at that port and each run uses `127.0.0.1` as its `proxyAddress`.
An invalid port, or one that can't be used, stops startup.

`FACTORY_PROXY_SETTINGS` gives the absolute path of a settings folder or a single JSON file.

```json
{
  "version": 1,
  "runs": [
    {
      "tokenSha256": "<SHA-256 of the run's token, in hex>",
      "proxyAddress": "<the proxy's IPv4 address for this run>",
      "hosts": ["registry.npmjs.org"]
    }
  ]
}
```

Set `"hosts": "any"` in place of the list to allow any valid host name for CONNECT and plain HTTP.
Replacing `"any"` with a list closes all plain HTTP connections and tunnels to hosts outside that list.
Listed runs receive 405 for plain HTTP except for the local refusals page and a granted npm download.

An authenticated `GET http://refused.proxy.invalid/` returns the run's last 20 refusals since its previous read as plain text, one per line, then clears them.
The proxy never resolves or connects to that name.
Removing a run or moving it to another settings file discards its refusals.

- The owner controls the folder and mounts it read-only when using a container.
  Node opens entries by path, so the owner must keep the folder and its parents stable.
  Replacing a folder with a link during a scan is outside this boundary.
- A directory at startup selects folder mode. Otherwise the path names a single file, which may be created later. Changing the kind of path grants nothing. Folder mode reads only regular `settings.json` and lowercase `<project-uuid>.json` files and refuses symbolic links.
- A file loses its grants if it exceeds 1 MiB, becomes invalid or unreadable, or disappears. The whole folder is refused above 64 settings files, 4 MiB of settings or 128 entries including temporary files. Repeating a token digest and address grants nothing for that pair.
- Replace files by rename.
  The proxy checks twice a second and uses the last snapshot for new connections.
  Up to 32 unknown logins may wait for the next check for at most a second.
  Further unknown logins are refused immediately.
  It closes a connection within a second if its original file stops allowing it, even if another file allows it.
  Removing or changing the npm grant closes its downloads.
- The run gets `HTTP_PROXY` and `HTTPS_PROXY` set to `http://<token>@<proxyAddress>:<port>`.
  The token is the user name and the password is empty.
  Without a container the URL is `http://<token>:@<proxyAddress>:<port>`, because some tools otherwise ask for a password.
  Only open runs also get `http_proxy` and `https_proxy` set to the same URL.
- Each finished or refused connection is one JSON line on standard output with `host`, `sent`, `received` and `answer`. No header, content or token is logged. Any client chooses the host name in a refused line, so treat that name as untrusted text.
- `{"settings":"applied","runs":1,"closed":2}` follows changed settings, once every connection that they no longer allow is closed. `refused` in place of `applied` means some settings could not be used. Only a successful initial load after the listener binds includes `"ready":true`, with the listener's `port`.
- Refusal responses carry `X-Proxy-Answer` with `no_run` (407), `host_not_listed` or `private_address` (403), `not_connect` (405), `name_not_found` (502) or `too_many` (503).
  The status line explains the refusal and includes the validated host and refused IP address when available.
  Plain HTTP repeats the message in the body.
  Refusals after CONNECT succeeds close the connection.

For sandbox containers, run the proxy in a container because a run's network has no way to the host.
It needs no image of its own.
Create the settings folder first and mount the whole folder.

```sh
docker run --detach --user 10002:10002 --read-only --cap-drop ALL --security-opt no-new-privileges \
  --sysctl net.ipv4.ip_forward=0 --memory 256m --pids-limit 64 \
  --mount type=bind,src="$PWD/apps/proxy",dst=/app,readonly \
  --mount type=bind,src=/path/to/settings,dst=/settings,readonly \
  --env FACTORY_PROXY_SETTINGS=/settings \
  node:26-trixie-slim node /app/src/main.ts
```

The user is one that no sandbox has. At its start the container has only the runtime's default network. The proxy closes every connection to its address there without an answer, and on a run's address every one whose caller isn't in that run's network. So other containers can't take the places of runs, not even by a route of their own.

Wait for the line with `"ready":true` before you attach a run's network. The proxy would take an earlier one for the default network and close its connections. For the same reason replace the container instead of restarting it.

Then attach it to each run's network, read its address there and write the settings. `images/test/proxy.test.ts` does all of this with the container runtime and checks it from inside sandbox containers.

## State

The proxy keeps the last settings, open connections and unread refusals in memory.
A connection goes from checking to greeting (CONNECT only), connecting and open, and from each of them to closed.
Only connecting reaches out.
Replacing the proxy process closes every connection and clears all refusals, and the new one reads the settings again.
