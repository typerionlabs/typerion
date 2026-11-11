import {expect, test, vi} from 'vite-plus/test';

import {createLocalNetworkCheck} from '#/localNetwork.ts';

/*
 * Constants.
 */

const ALLOWED = ['http://localhost:4100'];

/** Stand-in DNS answers, so no test depends on a real name. */
const ANSWERS: Readonly<Record<string, readonly string[]>> = {
  'tailnet.example': ['100.101.102.103'],
  'mixed.example': ['93.184.215.14', '10.0.0.7'],
  'mapped.example': ['::ffff:127.0.0.1'],
  'public.example': ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c']
};

/*
 * Tests.
 */

test.each([
  ['a name whose answer is private', 'https://tailnet.example/data.json', 'local-address'],
  ['a name with a public and a private answer', 'https://mixed.example/', 'local-address'],
  ['a name answering an IPv4-mapped loopback', 'https://mapped.example/', 'local-address'],
  ['a name with only public answers', 'https://public.example/', undefined],
  [
    'a name that fails to resolve, which the browser may still resolve',
    'https://missing.example/',
    'unresolved'
  ],
  ['a private address', 'http://192.168.1.4/', 'local-address'],
  ['a multicast address', 'http://224.0.0.1/', 'local-address'],
  ['the broadcast address', 'http://255.255.255.255/', 'local-address'],
  ['a unique-local IPv6 address', 'http://[fd00::1]/', 'local-address'],
  ['a link-local IPv6 address', 'http://[fe80::1]/', 'local-address'],
  ['a site-local IPv6 address', 'http://[fec0::1]/', 'local-address'],
  ['an IPv6 multicast address', 'http://[ff02::1]/', 'local-address'],
  ['a public IPv4 address mapped into IPv6', 'http://[::ffff:93.184.215.14]/', undefined],
  ['IPv4 loopback in the translated form', 'http://[::ffff:0:127.0.0.1]/', 'local-address'],
  ["an address in NAT64's local-use prefix", 'http://[64:ff9b:1::a00:1]/', 'local-address'],
  ['IPv4 loopback mapped into IPv6', 'http://[::ffff:127.0.0.1]/', 'local-address'],
  ['IPv4 loopback in the IPv4-compatible form', 'http://[::7f00:1]/', 'local-address'],
  ['a private IPv4 address through NAT64', 'http://[64:ff9b::a00:1]/', 'local-address'],
  ['a public IPv4 address through NAT64', 'http://[64:ff9b::5db8:d70e]/', undefined],
  ['loopback through 6to4', 'http://[2002:7f00:1::]/', 'local-address'],
  ['a public IPv6 address', 'http://[2606:2800:21f:cb07:6820:80da:af6b:8b2c]/', undefined],
  ['a public address', 'http://93.184.215.14/', undefined],
  ['a `localhost` name with a trailing dot', 'http://app.localhost./', 'local-address'],
  ["one of the run's own origins", 'http://localhost:4100/run.js', undefined]
])('%s: refused as %s', async (_case, url, reason) => {
  const check = createLocalNetworkCheck(ALLOWED, resolveFromAnswers);
  expect(await check(new URL(url))).toBe(reason);
});

test('a name is looked up once per run, however often it is fetched', async () => {
  const resolve = vi.fn(resolveFromAnswers);
  const check = createLocalNetworkCheck(ALLOWED, resolve);
  await Promise.all([check(new URL('https://public.example/a')), check(new URL('wss://public.example/b'))]);
  await check(new URL('https://public.example/c'));
  expect(resolve).toHaveBeenCalledTimes(1);
  const next = createLocalNetworkCheck(ALLOWED, resolve);
  await next(new URL('https://public.example/a'));
  expect(resolve).toHaveBeenCalledTimes(2);
});

test('an address is never looked up', async () => {
  const resolve = vi.fn(resolveFromAnswers);
  await createLocalNetworkCheck(ALLOWED, resolve)(new URL('http://93.184.215.14/'));
  expect(resolve).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

async function resolveFromAnswers(hostname: string): Promise<readonly string[]> {
  const answers = ANSWERS[hostname];
  if (answers === undefined) {
    throw new Error(`queryA ENOTFOUND ${hostname}`);
  }
  return answers;
}
