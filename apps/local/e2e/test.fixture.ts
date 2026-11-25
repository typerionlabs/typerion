import {test as base} from '@playwright/test';
import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';

export {expect} from '@playwright/test';

export const test = base.extend({
  context: async ({context}, provide) => {
    await cacheTestAssets({context});
    try {
      await provide(context);
    } finally {
      reportTestAssets({context});
    }
  }
});
