import {createServerFn} from '@tanstack/react-start';
import {getRequest} from '@tanstack/react-start/server';
import * as v from 'valibot';

import {computeSandboxOrigin} from '#/lib/origins.ts';
import {readFolderMount} from '#/server/folderRequests.ts';

export const readAboutPage = createServerFn({method: 'GET'})
  .validator((input: unknown) => v.parse(v.undefined(), input))
  .handler(async () => {
    // Notebook parsing stays on the server, outside every reader's client graph.
    const {readAbout} = await import('#/about/about.ts');
    const request = getRequest();
    const folder = await readFolderMount(request);
    return {
      source: readAbout(folder === undefined ? 'browser' : 'folder'),
      sandboxOrigin: computeSandboxOrigin('about', new URL(request.url))
    };
  });
