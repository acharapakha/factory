---
kind: app
name: proxy
purpose: Give each run's container a way out to its listed hosts and to nothing else.
imports: []
external: []
---

# proxy (app)

Purpose: Give each run's container a way out to its listed hosts and to nothing else.

## Boundary

One forward proxy for all runs. It accepts only `CONNECT <host>:443` and passes the TLS connection on unopened, so a client sees the real certificate and needs no certificate setting. It decides per connection from its settings. Which hosts a run may reach, the run's token and its network belong to the caller, who writes the settings.

A connection passes only if all of this holds. It is checked in this order, all of it before a connection to the outside is opened:

1. It has the token of a run and arrived on that run's network.
2. The host is on the run's list, exactly as written there, and the port is 443.
3. The host has only public IPv4 addresses. The connection goes to the address that was checked, without a second lookup.
4. The server name in the TLS greeting is the requested host. A greeting without a name, with two names or with an encrypted part is refused.

What it can't see: anything inside TLS. A listed host can receive data from the agent, and a host behind a shared front end could be asked for another site inside the connection. So list only hosts that you would trust with the run's files.

Not supported, and refused: plain HTTP, other ports, addresses in place of names, name patterns, hosts with only an IPv6 address. Up to 256 connections per run; more are refused with `too_many`.

## Interface

`pnpm start` listens on port 8080 of every address and reads `FACTORY_PROXY_SETTINGS`, the absolute path of a settings folder or a single JSON file:

```json
{
  "version": 1,
  "runs": [
    {
      "tokenSha256": "<SHA-256 of the run's token, in hex>",
      "proxyAddress": "<the proxy's IPv4 address on the run's network>",
      "hosts": ["registry.npmjs.org"]
    }
  ]
}
```

- The owner controls the folder and mounts it read-only. Node opens entries by path, so the owner must keep the folder and its parents stable. Replacing a folder with a link during a scan is outside this boundary.
- A directory at startup selects folder mode. Otherwise the path names a single file, which may be created later. Changing the kind of path grants nothing. Folder mode reads only regular `settings.json` and lowercase `<project-uuid>.json` files and refuses symbolic links.
- A file loses its grants if it exceeds 1 MiB, becomes invalid or unreadable, or disappears. The whole folder is refused above 64 settings files, 4 MiB of settings or 128 entries including temporary files. Repeating a token digest and address grants nothing for that pair.
- Replace files by rename. The proxy checks twice a second and uses the last snapshot for new connections. Up to 32 unknown logins may wait for the next check for at most a second. Further unknown logins are refused immediately. It closes a tunnel within a second if its original file stops allowing it, even if another file allows it.
- The container gets `HTTPS_PROXY=http://<token>@<proxyAddress>:8080`. The token is the user name and the password is empty.
- Each finished or refused connection is one JSON line on standard output with `host`, `sent`, `received` and `answer`. No header, content or token is logged. Any client chooses the host name in a refused line, so treat that name as untrusted text.
- `{"settings":"applied","runs":1,"closed":2}` follows changed settings, once every connection that they no longer allow is closed. `refused` in place of `applied` means some settings could not be used. Only a successful initial load after the listener binds includes `"ready":true`.
- Refusals before the tunnel opens carry the answer in `X-Proxy-Answer`: `no_run` (407), `host_not_listed` and `private_address` (403), `not_connect` (405), `name_not_found` (502), `too_many` (503). Later ones close the connection.

The proxy runs as a container, because a run's network has no way to the host. It needs no image of its own. Create the settings folder first and mount the folder, not the file:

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

In memory: the last settings and the open connections. A connection goes from checking to greeting, connecting and open, and from each of them to closed. Only connecting reaches out. Replacing the container closes every connection, and the new one reads the settings again.
