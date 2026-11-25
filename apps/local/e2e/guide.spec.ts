import {expect, test} from './test.fixture.ts';

/*
 * Tests.
 */

test('the app serves each guide topic as Markdown, and a 404 for a topic it lacks', async ({request}) => {
  const topic = await request.get('/guide/start.md');
  expect(topic.status()).toBe(200);
  expect(topic.headers()['content-type']).toBe('text/markdown; charset=utf-8');
  expect(await topic.text()).toMatch(/^# Start here\n/);

  const missing = await request.get('/guide/nowhere.md');
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain('The topics are start,');

  const head = await request.head('/guide/start.md');
  expect(head.status()).toBe(200);
  expect(head.headers()['content-type']).toBe('text/markdown; charset=utf-8');
  expect(await head.text()).toBe('');
});
