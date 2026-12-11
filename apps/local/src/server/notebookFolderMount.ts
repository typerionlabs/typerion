import {createServerFn} from '@tanstack/react-start';
import {getRequest} from '@tanstack/react-start/server';

import {readFolderMount} from '#/server/folderRequests.ts';

/** Carries the folder's name and notebooks through the root loader, so the first paint lists them. */
export const readRequestFolderMount = createServerFn({method: 'GET'}).handler(() =>
  readFolderMount(getRequest())
);
