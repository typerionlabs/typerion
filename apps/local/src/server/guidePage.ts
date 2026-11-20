/*
 * The guide's topics at `/guide/<topic>.md`, each its Markdown as written, for an agent that reads the
 * app over HTTP.
 */

import {composeGuide} from '@typerionlabs/library/guide';
import type {Guide} from '@typerionlabs/library/guide';

/*
 * Constants.
 */

const HTTP_NOT_FOUND = 404;

/** The guide this app serves: the library's topics, with none added. */
const GUIDE = composeGuide();

/*
 * Helpers.
 */

/** The topic's Markdown from `guide`, or a 404 that names every topic for one the guide lacks. */
export function answerGuideTopic(topic: string, guide: Guide = GUIDE): Response {
  const source = guide.readTopic(topic);
  if (source === undefined) {
    const topics = guide.topics.map(entry => entry.id).join(', ');
    return respond(
      `There's no guide topic "${topic}". The topics are ${topics}.\n`,
      HTTP_NOT_FOUND,
      'text/plain'
    );
  }
  return respond(source, undefined, 'text/markdown');
}

/** The 404 repeats the address it was given, so a browser must never sniff it as HTML. */
function respond(text: string, status: number | undefined, type: 'text/plain' | 'text/markdown'): Response {
  return new Response(text, {
    status,
    headers: {'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff'}
  });
}
