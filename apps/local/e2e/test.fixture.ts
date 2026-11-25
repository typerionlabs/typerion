import {test as base} from '@playwright/test';
import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';

export {expect} from '@playwright/test';

export const test = base.extend({
  context: async ({context}, provide) => {
    await cacheTestAssets({context});
    await context.addInitScript(() => {
      const scrolling = new Set<EventTarget>();
      document.addEventListener(
        'scroll',
        event => {
          if (event.target !== null) {
            scrolling.add(event.target);
            document.documentElement.setAttribute('data-e2e-scrolling', '');
          }
        },
        {capture: true}
      );
      document.addEventListener(
        'scrollend',
        event => {
          if (event.target !== null) {
            scrolling.delete(event.target);
          }
          if (scrolling.size === 0) {
            document.documentElement.removeAttribute('data-e2e-scrolling');
          }
        },
        {capture: true}
      );
    });
    try {
      await provide(context);
    } finally {
      reportTestAssets({context});
    }
  }
});
