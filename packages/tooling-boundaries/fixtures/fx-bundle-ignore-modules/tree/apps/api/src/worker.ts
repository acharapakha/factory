// Switches the bundler's own guard off for pg's built-ins.
export const bundlerOptions = { ignoreModules: ["net", "tls", "dns", "fs"] };
