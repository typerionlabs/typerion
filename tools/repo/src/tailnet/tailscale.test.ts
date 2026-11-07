import {expect, test} from 'vitest';

import {fetchTailnetCredentials, findTailnet} from '#/tailnet/tailscale.ts';
import type {CliRun, Tailnet} from '#/tailnet/tailscale.ts';

/*
 * Constants.
 */

const HOSTNAME = 'mac.tail1234.ts.net';

const APP_CLI = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';

const RUNNING_STATUS = {
  BackendState: 'Running',
  Self: {DNSName: `${HOSTNAME}.`, TailscaleIPs: ['100.64.0.1', 'fd7a:115c:a1e0::1']},
  CertDomains: [HOSTNAME]
};

const TAILNET: Tailnet = {hostname: HOSTNAME, addresses: ['100.64.0.1'], cli: 'tailscale', certs: 'on'};

const CERT_OUTPUT = [
  '-----BEGIN CERTIFICATE-----\nleaf\n-----END CERTIFICATE-----',
  '-----BEGIN CERTIFICATE-----\nissuer\n-----END CERTIFICATE-----',
  '-----BEGIN EC PRIVATE KEY-----\nkey\n-----END EC PRIVATE KEY-----',
  ''
].join('\n');

/*
 * Tests.
 */

test('a running, signed-in Tailscale with certificates on is this machine’s name and addresses', async () => {
  expect(await findTailnet(answerStatus('tailscale', RUNNING_STATUS))).toEqual({
    kind: 'up',
    tailnet: {
      hostname: HOSTNAME,
      addresses: ['100.64.0.1', 'fd7a:115c:a1e0::1'],
      cli: 'tailscale',
      certs: 'on'
    }
  });
});

test('certificates are off while the tailnet issues none for the name', async () => {
  for (const certDomains of [null, [], ['other.tail1234.ts.net']]) {
    const lookup = await findTailnet(
      answerStatus('tailscale', {...RUNNING_STATUS, CertDomains: certDomains})
    );
    expect(lookup.kind === 'up' && lookup.tailnet.certs, String(certDomains)).toBe('off');
  }
});

test('the Mac app’s CLI is used when none is on the PATH', async () => {
  const lookup = await findTailnet(answerStatus(APP_CLI, RUNNING_STATUS));
  expect(lookup.kind === 'up' && lookup.tailnet.cli).toBe(APP_CLI);
});

test('no CLI, or one that fails, is no tailnet', async () => {
  expect(await findTailnet(() => Promise.resolve(undefined))).toEqual({kind: 'absent'});
});

test('a stopped or signed-out Tailscale, or an answer that names no machine, says why', async () => {
  for (const [status, why] of [
    [{...RUNNING_STATUS, BackendState: 'Stopped'}, 'stopped'],
    [{BackendState: 'NeedsLogin', Self: {DNSName: '', TailscaleIPs: []}, CertDomains: null}, 'signed out'],
    [{...RUNNING_STATUS, BackendState: 'Wedged'}, 'in the Wedged state'],
    [{...RUNNING_STATUS, Self: {DNSName: `${HOSTNAME}.`, TailscaleIPs: ['not-an-ip']}}, 'without a tailnet'],
    [{...RUNNING_STATUS, Self: undefined}, 'without a tailnet'],
    ['not json', 'nothing readable']
  ] as const) {
    const lookup = await findTailnet(answerStatus('tailscale', status));
    expect(lookup.kind === 'down' && lookup.why, JSON.stringify(status)).toContain(why);
  }
});

test("a certificate's chain and key come apart from one call's output", async () => {
  const run: CliRun = (_cli, args) => Promise.resolve(args[0] === 'cert' ? CERT_OUTPUT : undefined);
  expect(await fetchTailnetCredentials(TAILNET, run)).toEqual({
    cert: '-----BEGIN CERTIFICATE-----\nleaf\n-----END CERTIFICATE-----\n-----BEGIN CERTIFICATE-----\nissuer\n-----END CERTIFICATE-----\n',
    key: '-----BEGIN EC PRIVATE KEY-----\nkey\n-----END EC PRIVATE KEY-----\n'
  });
});

test('a failed call, or output missing a part, is no certificate', async () => {
  const keyOnly = CERT_OUTPUT.replaceAll(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g, '');
  for (const output of [undefined, keyOnly, '-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----']) {
    expect(await fetchTailnetCredentials(TAILNET, () => Promise.resolve(output))).toBeUndefined();
  }
});

/*
 * Helpers.
 */

/** A CLI found only at `cli`, which answers `status` with `status`, as JSON unless it's a string. */
function answerStatus(cli: string, status: unknown): CliRun {
  const output = typeof status === 'string' ? status : JSON.stringify(status);
  return (candidate, args) => Promise.resolve(candidate === cli && args[0] === 'status' ? output : undefined);
}
