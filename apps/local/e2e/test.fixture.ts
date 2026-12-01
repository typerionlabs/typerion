import {test as base} from '@playwright/test';
import {TEST_ASSET_FIXTURES} from '@typerionlabs/config/playwrightAssets';
import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';

export {expect} from '@playwright/test';

/*
 * Types.
 */

export type ListingOptions = {listingDelivery: 'natural' | 'held'};

/*
 * Config.
 */

export const test = base.extend(TEST_ASSET_FIXTURES).extend<ListingOptions>({
  listingDelivery: ['natural', {option: true}],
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
