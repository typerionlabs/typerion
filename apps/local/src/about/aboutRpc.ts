import {createServerFn} from '@tanstack/react-start';
import * as v from 'valibot';

export const readAboutPage = createServerFn({method: 'GET'})
  .validator((input: unknown) => v.parse(v.undefined(), input))
  .handler(async () => {
    // Notebook parsing stays on the server, outside every reader's client graph.
    const {readAbout} = await import('#/about/about.ts');
    return readAbout();
  });
