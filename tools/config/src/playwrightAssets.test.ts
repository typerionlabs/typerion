import {EventEmitter} from 'node:events';

import type {Request, TestInfo} from 'playwright/test';
import {expect, test} from 'vite-plus/test';

import {TEST_ASSET_FIXTURES} from '#/playwrightAssets.ts';

/*
 * Constants.
 */

const NETWORK_CHANGED = "the host's network changed during this test: environment fault, rerun is legitimate";

/*
 * Tests.
 */

test.each(['failed', 'timedOut'] as const)(
  'a network change labels a %s test without replacing its failure',
  async status => {
    const context = new EventEmitter();
    const original = {message: 'The notebook did not hydrate'};
    const result = {status, errors: [original], annotations: []} as unknown as TestInfo;
    await runContextFixture(context, result, async () => {
      context.emit('requestfailed', failedRequest('net::ERR_NETWORK_CHANGED'));
      context.emit('requestfailed', failedRequest('net::ERR_NETWORK_CHANGED'));
    });
    expect(result.status).toBe(status);
    expect(result.errors).toEqual([original, {message: NETWORK_CHANGED}]);
    expect(result.annotations).toEqual([{type: 'environment fault', description: NETWORK_CHANGED}]);
    expect(context.listenerCount('requestfailed')).toBe(0);
  }
);

test.each([
  ['passed', 'net::ERR_NETWORK_CHANGED'],
  ['skipped', 'net::ERR_NETWORK_CHANGED'],
  ['failed', 'net::ERR_INTERNET_DISCONNECTED'],
  ['failed', 'net::ERR_ABORTED']
] as const)('a %s test with %s is not labeled as a host change', async (status, errorText) => {
  const context = new EventEmitter();
  const result = {status, errors: [], annotations: []} as unknown as TestInfo;
  await runContextFixture(context, result, async () => {
    context.emit('requestfailed', failedRequest(errorText));
  });
  expect(result).toEqual({status, errors: [], annotations: []});
});

test('a failed test with no failed requests is not labeled as a host change', async () => {
  const result = {status: 'failed', errors: [], annotations: []} as unknown as TestInfo;
  await runContextFixture(new EventEmitter(), result, async () => undefined);
  expect(result.annotations).toEqual([]);
  expect(result.errors).toEqual([]);
});

/*
 * Helpers.
 */

async function runContextFixture(
  context: EventEmitter,
  result: TestInfo,
  use: () => Promise<void>
): Promise<void> {
  const fixture = TEST_ASSET_FIXTURES.context;
  if (typeof fixture !== 'function') {
    throw new Error('The shared context fixture must watch failed requests.');
  }
  const args = {context} as unknown as Parameters<typeof fixture>[0];
  await fixture(args, use, result);
}

function failedRequest(errorText: string): Request {
  return {failure: () => ({errorText})} as Request;
}
