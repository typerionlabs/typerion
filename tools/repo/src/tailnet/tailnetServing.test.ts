import {expect, test} from 'vitest';

import {announceTailnet, computeServerEnv, serveTailnet, waitForServers} from '#/tailnet/tailnetServing.ts';
import type {AnnouncingDeps, ServedTailnet, ServingDeps} from '#/tailnet/tailnetServing.ts';
import type {TailnetServer} from '#/tailnet/tailnetSummary.ts';
import type {CliRun} from '#/tailnet/tailscale.ts';

/*
 * Types.
 */

type ProxyStart = Parameters<ServingDeps['startProxy']>[0];

/** A fake's record of what it was asked to do. */
type Calls = {
  readonly proxies: ProxyStart[];
  readonly stopped: number[];
  readonly printed: string[];
};

/*
 * Constants.
 */

const HOSTNAME = 'mac.tail1234.ts.net';

const SERVERS: readonly TailnetServer[] = [{port: 5380, shown: {label: 'App', path: '/'}}, {port: 5381}];

const STATUS = {
  BackendState: 'Running',
  Self: {DNSName: `${HOSTNAME}.`, TailscaleIPs: ['100.64.0.1', 'fd7a:115c:a1e0::1']},
  CertDomains: [HOSTNAME]
};

const CERT_OUTPUT =
  '-----BEGIN CERTIFICATE-----\nleaf\n-----END CERTIFICATE-----\n-----BEGIN EC PRIVATE KEY-----\nkey\n-----END EC PRIVATE KEY-----\n';

/*
 * Tests.
 */

test('with certificates on, each server gets an HTTPS proxy on the Tailscale addresses alone', async () => {
  const {deps, calls} = createServingDeps(answerCli(STATUS, CERT_OUTPUT));
  const served = await serveTailnet(SERVERS, 'tailnet', deps);
  expect(served?.env).toEqual({TYPERION_TAILNET_URL: `https://${HOSTNAME}`});
  expect(
    calls.proxies.map(proxy => [proxy.port, proxy.addresses, proxy.credentials?.cert !== undefined])
  ).toEqual([
    [5380, ['100.64.0.1', 'fd7a:115c:a1e0::1'], true],
    [5381, ['100.64.0.1', 'fd7a:115c:a1e0::1'], true]
  ]);
  expect(served?.rows).toContain(`https://${HOSTNAME}:5380/`);
  expect(served?.loopbackUrls).toEqual(['http://127.0.0.1:5380/']);
  expect(calls.printed).toEqual([expect.stringContaining(`Getting Tailscale's certificate for ${HOSTNAME}`)]);
});

test('with certificates off, the tailnet gets plain HTTP and one line saying how to turn them on', async () => {
  const {deps, calls} = createServingDeps(answerCli({...STATUS, CertDomains: null}, undefined));
  const served = await serveTailnet(SERVERS, 'tailnet', deps);
  expect(served?.env).toEqual({TYPERION_TAILNET_URL: `http://${HOSTNAME}`});
  expect(calls.proxies.every(proxy => proxy.credentials === undefined)).toBe(true);
  expect(calls.printed).toHaveLength(1);
  expect(calls.printed[0]).toContain('admin console');
});

test('without `--tailscale`, Tailscale is never asked and nothing is served', async () => {
  const asked: string[] = [];
  const run: CliRun = cli => {
    asked.push(cli);
    return Promise.resolve(undefined);
  };
  const {deps, calls} = createServingDeps(run);
  expect(await serveTailnet(SERVERS, 'loopback', deps)).toBeUndefined();
  expect([...asked, ...calls.proxies, ...calls.printed]).toEqual([]);
});

test('with no Tailscale CLI, nothing is served, and one line says so', async () => {
  const {deps, calls} = createServingDeps(() => Promise.resolve(undefined));
  expect(await serveTailnet(SERVERS, 'tailnet', deps)).toBeUndefined();
  expect(calls.proxies).toEqual([]);
  expect(calls.printed).toEqual([expect.stringContaining('No Tailscale CLI answered')]);
});

test('a certificate that never comes leaves the tailnet on plain HTTP, saying how to see why', async () => {
  const {deps, calls} = createServingDeps(answerCli(STATUS, undefined));
  const served = await serveTailnet(SERVERS, 'tailnet', deps);
  expect(served?.env).toEqual({TYPERION_TAILNET_URL: `http://${HOSTNAME}`});
  expect(calls.proxies.map(proxy => proxy.credentials)).toEqual([undefined, undefined]);
  expect(calls.printed.at(-1)).toContain(`tailscale cert ${HOSTNAME}`);
});

test('a Tailscale that is stopped or signed out says so, and serves nothing', async () => {
  const {deps, calls} = createServingDeps(answerCli({...STATUS, BackendState: 'NeedsLogin'}, undefined));
  expect(await serveTailnet(SERVERS, 'tailnet', deps)).toBeUndefined();
  expect(calls.proxies).toEqual([]);
  expect(calls.printed).toEqual([expect.stringContaining('Tailscale is signed out')]);
});

test('a port the tailnet can’t take stops the proxies started, and keeps the servers on this machine', async () => {
  const {deps, calls} = createServingDeps(answerCli(STATUS, CERT_OUTPUT), {failingPort: 5381});
  expect(await serveTailnet(SERVERS, 'tailnet', deps)).toBeUndefined();
  expect(calls.stopped).toEqual([5380]);
  expect(calls.printed.at(-1)).toContain('port 5381');
});

test('the servers drop a tailnet name they inherit unless one is served', () => {
  const inherited = {PATH: '/bin', TYPERION_TAILNET_URL: 'https://stale.ts.net'};
  expect(computeServerEnv(inherited, undefined)).toEqual({PATH: '/bin'});
  const served = {...createServed(), env: {TYPERION_TAILNET_URL: `https://${HOSTNAME}`}};
  expect(computeServerEnv(inherited, served)).toEqual({
    PATH: '/bin',
    TYPERION_TAILNET_URL: `https://${HOSTNAME}`
  });
});

test('the addresses print once every shown server answers', async () => {
  const answers = [false, false, true];
  const {deps, printed} = createAnnouncingDeps(() => Promise.resolve(answers.shift() ?? true));
  await announceTailnet(createServed(), new Promise(() => undefined), deps);
  expect(printed).toEqual(['\nAlso on the tailnet:\n  App  rows\n']);
});

test('a wait ends when the servers exit first, saying so', async () => {
  const deps = {checkIsAnswering: () => Promise.resolve(false), pause: () => Promise.resolve()};
  expect(await waitForServers(['http://127.0.0.1:6006/index.json'], Promise.resolve(1), deps)).toBe('exited');
});

test('nothing prints once the servers have exited', async () => {
  const {deps, printed} = createAnnouncingDeps(() => Promise.resolve(false));
  await announceTailnet(createServed(), Promise.resolve(1), deps);
  expect(printed).toEqual([]);
});

/*
 * Helpers.
 */

/** A CLI that answers `status` with `status`, and `cert` with `certOutput`. */
function answerCli(status: unknown, certOutput: string | undefined): CliRun {
  return (_cli, args) => {
    if (args[0] === 'status') {
      return Promise.resolve(JSON.stringify(status));
    }
    return Promise.resolve(args[0] === 'cert' ? certOutput : undefined);
  };
}

/** Serving through `run`, with proxies that record each start and stop, and fail at `failingPort`. */
function createServingDeps(
  run: CliRun,
  options: {readonly failingPort?: number} = {}
): {readonly deps: ServingDeps; readonly calls: Calls} {
  const calls: Calls = {proxies: [], stopped: [], printed: []};
  const deps: ServingDeps = {
    run,
    startProxy: proxy => {
      if (proxy.port === options.failingPort) {
        return Promise.reject(new Error('EADDRINUSE'));
      }
      calls.proxies.push(proxy);
      return Promise.resolve(() => {
        calls.stopped.push(proxy.port);
        return Promise.resolve();
      });
    },
    print: line => calls.printed.push(line)
  };
  return {deps, calls};
}

function createAnnouncingDeps(checkIsAnswering: AnnouncingDeps['checkIsAnswering']): {
  readonly deps: AnnouncingDeps;
  readonly printed: string[];
} {
  const printed: string[] = [];
  return {
    deps: {checkIsAnswering, pause: () => Promise.resolve(), print: line => printed.push(line)},
    printed
  };
}

function createServed(): ServedTailnet {
  return {
    url: `https://${HOSTNAME}`,
    env: {},
    rows: '  App  rows',
    loopbackUrls: ['http://127.0.0.1:5380/'],
    stop: () => Promise.resolve()
  };
}
