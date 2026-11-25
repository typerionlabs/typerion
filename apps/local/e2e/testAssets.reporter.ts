import type {Reporter} from '@playwright/test/reporter';

const NETWORK_PREFIX = '[test-assets] network ';

/** @sideEffect The returned reporter prints the run's dependency fetch count. */
export default function TestAssetsReporter(): Reporter {
  const counts = {networkRequests: 0, tail: ''};
  const misses = new Set<string>();
  return {
    onStdOut(chunk) {
      const lines = (counts.tail + chunk.toString()).split('\n');
      counts.tail = lines.at(-1) ?? '';
      for (const line of lines.slice(0, -1)) {
        const prefix = line.indexOf(NETWORK_PREFIX);
        if (prefix !== -1) {
          counts.networkRequests += 1;
          misses.add(line.slice(prefix + NETWORK_PREFIX.length).trim());
        }
      }
    },
    onEnd() {
      console.log(`[test-assets] run complete: ${counts.networkRequests} cache upstream fetches`);
      for (const url of misses) {
        console.log(`[test-assets] run miss ${url}`);
      }
    }
  };
}
