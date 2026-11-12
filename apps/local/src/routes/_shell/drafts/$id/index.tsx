import {createFileRoute, redirect} from '@tanstack/react-router';

/*
 * Components.
 */

/** A local draft is never published, so its address opens its editor. */
export const Route = createFileRoute('/_shell/drafts/$id/')({
  beforeLoad: ({params}) => {
    throw redirect({to: '/drafts/$id/edit', params, statusCode: 308});
  }
});
