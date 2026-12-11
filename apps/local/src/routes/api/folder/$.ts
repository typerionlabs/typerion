import {createFileRoute} from '@tanstack/react-router';

import {answerFolderRequest} from '#/server/folderRequests.ts';

/*
 * Config.
 */

/** The page's requests for the folder of notebooks the command serves, when it serves one. */
export const Route = createFileRoute('/api/folder/$')({
  server: {
    handlers: {
      GET: ({request, params}) => answerFolderRequest(request, params._splat ?? ''),
      POST: ({request, params}) => answerFolderRequest(request, params._splat ?? '')
    }
  }
});
