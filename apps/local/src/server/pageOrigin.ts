import {createServerFn} from '@tanstack/react-start';
import {getRequest} from '@tanstack/react-start/server';

import {computeAppRequestUrl} from '#/server/requestUrl.ts';

/** Carries the page's own origin through the root loader, so links elsewhere render alike on both sides. */
export const readRequestPageOrigin = createServerFn({method: 'GET'}).handler(
  () => computeAppRequestUrl(getRequest().url).origin
);
