import {createServerFn} from '@tanstack/react-start';
import {getRequest} from '@tanstack/react-start/server';
import * as v from 'valibot';

import {computeSandboxOrigin} from '#/lib/origins.ts';

export const readAboutPage = createServerFn({method: 'GET'})
  .validator((input: unknown) => v.parse(v.undefined(), input))
  .handler(async () => {
    // Notebook parsing stays on the server, outside every reader's client graph.
    const {readAbout} = await import('#/about/about.ts');
    return {
      source: readAbout(),
      sandboxOrigin: computeSandboxOrigin('about', new URL(getRequest().url))
    };
  });
