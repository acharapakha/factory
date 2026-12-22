// A pure-JavaScript client: no Node built-in, so the bundler's own guard lets it through.
export async function get(url: string): Promise<number> {
  return (await fetch(url)).status;
}
