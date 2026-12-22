// The one gitleaks release this module runs. A version bump changes every value here
// together: the archive checksums come from the release's own checksums file, and the
// binary checksums are those of the `gitleaks` file inside each archive.

export type GitleaksTarget = "darwin-arm64" | "darwin-x64" | "linux-arm64" | "linux-x64";

export interface GitleaksPin {
  readonly version: string;
  readonly targets: Readonly<
    Record<GitleaksTarget, { readonly archive: string; readonly archiveSha256: string; readonly binarySha256: string }>
  >;
}

export const GITLEAKS: GitleaksPin = {
  version: "8.30.1",
  targets: {
    "darwin-arm64": {
      archive: "gitleaks_8.30.1_darwin_arm64.tar.gz",
      archiveSha256: "b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5",
      binarySha256: "ba52fb1bfabbcde42f032afad3d6e0b19dff8ed105229a16e7caa338bbc0e84f",
    },
    "darwin-x64": {
      archive: "gitleaks_8.30.1_darwin_x64.tar.gz",
      archiveSha256: "dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709",
      binarySha256: "cee01fea7173f1b779dff188e1c26ecbcb4027d394acc573b23aaf0be260e291",
    },
    "linux-arm64": {
      archive: "gitleaks_8.30.1_linux_arm64.tar.gz",
      archiveSha256: "e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080",
      binarySha256: "00e91bbe655bd7c47753e8cfe61cb76ea1a5d7e7702fe161ee40102b46b3823b",
    },
    "linux-x64": {
      archive: "gitleaks_8.30.1_linux_x64.tar.gz",
      archiveSha256: "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
      binarySha256: "88f91962aa2f93ac6ab281d553b9e125f5197bbbce38f9f2437f7299c32e5509",
    },
  },
};

/** The pinned target for a Node platform and architecture, or `undefined` when there is none. */
export function gitleaksTarget(platform: string, arch: string): GitleaksTarget | undefined {
  const key = `${platform}-${arch}`;
  return key === "darwin-arm64" || key === "darwin-x64" || key === "linux-arm64" || key === "linux-x64"
    ? key
    : undefined;
}
