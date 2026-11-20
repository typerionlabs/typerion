/*
 * The run announcer, loaded apart from a reader page's first load. A load that fails, as offline or after
 * a deploy removed the old chunk, means silence, never an error on the page: Vite's preload helper
 * already tells the page, whose router reloads to recover a removed module.
 */

import type {RunAnnouncer} from '#/runAnnouncer.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Constants.
 */

/**
 * The page's announcer, which starts loading as this module does, so it is there long before a page's
 * first run reports.
 */
export const withRunAnnouncer = createAnnouncerLoader(() => import('#/runAnnouncer.ts'));

/*
 * Helpers.
 */

/**
 * A loader that starts `load` at once. What it returns hands the announcer of `runs` to `use` once it
 * has loaded, or never if it can't load.
 * @sideEffect Starts loading the announcer.
 */
export function createAnnouncerLoader(
  load: () => Promise<{readonly readRunAnnouncer: (runs: RunStore) => RunAnnouncer}>
) {
  const loading = load().catch(() => undefined);
  return (runs: RunStore, use: (announcer: RunAnnouncer) => void): void => {
    void loading.then(module => {
      if (module !== undefined) {
        use(module.readRunAnnouncer(runs));
      }
    });
  };
}
