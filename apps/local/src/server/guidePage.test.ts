import {composeGuide, readGuideTopic} from '@typerionlabs/library/guide';
import {expect, it} from 'vite-plus/test';

import {answerGuideTopic} from '#/server/guidePage.ts';

/*
 * Tests.
 */

it('answers a topic with its Markdown as written', async () => {
  const response = answerGuideTopic('start');

  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
  expect(await response.text()).toBe(readGuideTopic('start'));
});

it("answers the converting topic, which the prompt for another tool's notebook points an agent at", async () => {
  const response = answerGuideTopic('converting');

  expect(response.status).toBe(200);
  expect(await response.text()).toMatch(/^# Converting a notebook\n/);
});

it('answers a topic the guide lacks with a 404 that names the topics, as text a browser never sniffs', async () => {
  const response = answerGuideTopic('<b>nowhere</b>');

  expect(response.status).toBe(404);
  expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(await response.text()).toMatch(
    /^There's no guide topic "<b>nowhere<\/b>"\. The topics are start, .+\.\n$/
  );
});

it('answers from a composed guide, its added topic served and named in the 404', async () => {
  const guide = composeGuide([
    {
      id: 'publishing',
      title: 'Publishing',
      summary: 'Publishing.',
      when: 'Before publishing.',
      source: '# Publishing\n'
    }
  ]);

  expect(await answerGuideTopic('publishing', guide).text()).toBe('# Publishing\n');
  expect(await answerGuideTopic('nowhere', guide).text()).toMatch(/, converting, publishing\.\n$/);
});
