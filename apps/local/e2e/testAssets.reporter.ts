import type {Reporter} from '@playwright/test/reporter';

const NETWORK_PREFIX = '[test-assets] network ';

/** @sideEffect The returned reporter prints the run's dependency fetch count. */
export default function TestAssetsReporter(): Reporter {
  const counts = {networkRequests: 0, tail: ''};
  return {
    onStdOut(chunk) {
      const text = counts.tail + chunk.toString();
      counts.networkRequests += text.match(/\[test-assets\] network /g)?.length ?? 0;
      counts.tail = text.slice(-(NETWORK_PREFIX.length - 1));
    },
    onEnd() {
      console.log(`[test-assets] run complete: ${counts.networkRequests} cache upstream fetches`);
    }
  };
}
