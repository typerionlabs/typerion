/*
 * Helpers.
 */

/** The major version in `wasm-opt --version` output such as `wasm-opt version 133 (version_133)`. */
export function parseWasmOptVersion(output: string): string | undefined {
  return /^wasm-opt version (\d+)/m.exec(output)?.[1];
}

/** The `channel` a `rust-toolchain.toml` pins, such as `1.93.0`. */
export function parseToolchainChannel(toml: string): string | undefined {
  return /^channel = "(.*)"/m.exec(toml)?.[1];
}

/** The `names` whose bytes differ between `fresh` and `vendored`, or that either lacks, in `names` order. */
export function computeDifferingFiles(
  names: readonly string[],
  fresh: ReadonlyMap<string, Uint8Array>,
  vendored: ReadonlyMap<string, Uint8Array>
): readonly string[] {
  return names.filter(name => {
    const freshBytes = fresh.get(name);
    const vendoredBytes = vendored.get(name);
    return (
      freshBytes === undefined ||
      vendoredBytes === undefined ||
      Buffer.compare(freshBytes, vendoredBytes) !== 0
    );
  });
}
