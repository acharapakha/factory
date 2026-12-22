/**
 * A local broker or a broker reachable at a Tailscale destination.
 */
export type AttachTarget =
  | {
      variant: "local";
    }
  | {
      variant: "ssh_tailscale";
      sshUser: string;
      /**
       * A Tailscale IPv4 or IPv6 address, or a MagicDNS name.
       */
      tailscaleHost: string;
    };
