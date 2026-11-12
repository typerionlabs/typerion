import {createFileRoute} from '@tanstack/react-router';

import {answerGuideTopic} from '#/server/guidePage.ts';

/*
 * Config.
 */

/** Start answers `HEAD` with this `GET`, without its body. */
export const Route = createFileRoute('/guide/{$topic}.md')({
  server: {handlers: {GET: ({params}) => answerGuideTopic(params.topic)}}
});
