/*
 * This machine on the tailnet, and Tailscale's certificate for its name, read from the Tailscale CLI.
 * Nothing here fails its caller: without the CLI, or a running, signed-in Tailscale, there's no tailnet,
 * and the lookup says why.
 * The CLI runs through `run`, so nothing but the caller decides how a process starts.
 */

import {isIP} from 'node:net';

/*
 * Types.
 */

/**
 * Runs the CLI at `cli` with `args`, and answers its output, or `undefined` when it's missing, fails,
 * or outlasts `timeoutMs`.
 */
export type CliRun = (cli: string, args: readonly string[], timeoutMs: number) => Promise<string | undefined>;

/**
 * This machine on the tailnet: its MagicDNS name, its Tailscale addresses, the CLI that found it, and
 * whether the tailnet issues HTTPS certificates for the name.
 */
export type Tailnet = {
  readonly hostname: string;
  readonly addresses: readonly string[];
  readonly cli: string;
  readonly certs: 'on' | 'off';
};

/**
 * What the Tailscale CLI says of this machine: on the tailnet, there but not on it for the reason
 * `why` gives, such as `stopped` or `signed out`, or no CLI that answers.
 */
export type TailnetLookup =
  | {readonly kind: 'up'; readonly tailnet: Tailnet}
  | {readonly kind: 'down'; readonly why: string}
  | {readonly kind: 'absent'};

/** A certificate chain and its key, as PEM. */
export type TlsCredentials = {readonly cert: string; readonly key: string};

/*
 * Constants.
 */

/** `tailscale` on the PATH, or the CLI inside the Mac app, which puts none on the PATH. */
const TAILSCALE_CLIS = ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'] as const;

/** Tailscale's state once it's up and signed in. */
const RUNNING_STATE = 'Running';

/** How a state other than `Running` reads in a sentence. Any other is named as it is. */
const DOWN_STATES: Readonly<Record<string, string>> = {
  Stopped: 'stopped',
  NeedsLogin: 'signed out',
  NeedsMachineAuth: 'waiting for an admin to approve this machine',
  Starting: 'still starting'
};

/** `status` answers from the local daemon, so a slow one is a stuck one. */
const STATUS_TIMEOUT_MS = 5000;

/** A first certificate proves the name to Let's Encrypt over DNS, which can take a minute or two. */
const CERT_TIMEOUT_MS = 180_000;

/** One PEM block, with its label, such as `CERTIFICATE` or `EC PRIVATE KEY`. */
const PEM_BLOCK = /-----BEGIN ([A-Z ]+)-----[\s\S]+?-----END \1-----/g;

const CERTIFICATE_LABEL = 'CERTIFICATE';

const PRIVATE_KEY_LABEL = /PRIVATE KEY$/;

/*
 * Helpers.
 */

/**
 * This machine on the tailnet, why Tailscale has it off the tailnet, or that no CLI answers.
 * @sideEffect Runs the Tailscale CLI, through `run`.
 */
export async function findTailnet(run: CliRun): Promise<TailnetLookup> {
  for (const cli of TAILSCALE_CLIS) {
    const output = await run(cli, ['status', '--json'], STATUS_TIMEOUT_MS);
    if (output !== undefined) {
      return parseStatus(output, cli);
    }
  }
  return {kind: 'absent'};
}

/**
 * Tailscale's certificate for this machine's name, renewed by Tailscale when it nears its expiry, or
 * `undefined` when none comes. Both parts come from one call, so a renewal between two calls can't pair
 * a certificate with another's key. They're written to stdout, since the Mac app's CLI runs in a
 * sandbox that can't write files where a caller keeps them.
 * @sideEffect Runs the Tailscale CLI, through `run`, which may issue a certificate.
 */
export async function fetchTailnetCredentials(
  tailnet: Tailnet,
  run: CliRun
): Promise<TlsCredentials | undefined> {
  const output = await run(
    tailnet.cli,
    ['cert', '--cert-file', '-', '--key-file', '-', tailnet.hostname],
    CERT_TIMEOUT_MS
  );
  return output === undefined ? undefined : splitPem(output);
}

/** `tailscale status --json`'s answer from `cli`, read only as far as a running machine's name. */
function parseStatus(output: string, cli: string): TailnetLookup {
  const status = parseJson(output);
  if (!checkIsRecord(status)) {
    return {kind: 'down', why: 'answering nothing readable'};
  }
  const state = String(status.BackendState);
  if (state !== RUNNING_STATE) {
    return {kind: 'down', why: DOWN_STATES[state] ?? `in the ${state} state`};
  }
  const self = checkIsRecord(status.Self) ? status.Self : {};
  const hostname = readHostname(self.DNSName);
  const addresses = readAddresses(self.TailscaleIPs);
  if (hostname === undefined || addresses.length === 0) {
    return {kind: 'down', why: 'without a tailnet name or address for this machine'};
  }
  return {kind: 'up', tailnet: {hostname, addresses, cli, certs: readCerts(status.CertDomains, hostname)}};
}

/** A MagicDNS name as a URL writes it, without the trailing dot Tailscale gives it. */
function readHostname(dnsName: unknown): string | undefined {
  const hostname = typeof dnsName === 'string' ? dnsName.replace(/\.$/, '').toLowerCase() : '';
  return hostname === '' ? undefined : hostname;
}

function readAddresses(ips: unknown): readonly string[] {
  return Array.isArray(ips) ? ips.filter(ip => typeof ip === 'string' && isIP(ip) !== 0) : [];
}

/** Whether the tailnet issues `hostname` a certificate. `certDomains` is `null` while it has them off. */
function readCerts(certDomains: unknown, hostname: string): Tailnet['certs'] {
  return Array.isArray(certDomains) && certDomains.includes(hostname) ? 'on' : 'off';
}

/** The certificates and the key in `output`, or `undefined` when either is missing. */
function splitPem(output: string): TlsCredentials | undefined {
  const blocks = [...output.matchAll(PEM_BLOCK)];
  const cert = blocks
    .filter(block => block[1] === CERTIFICATE_LABEL)
    .map(block => block[0])
    .join('\n');
  const key = blocks.find(block => PRIVATE_KEY_LABEL.test(block[1] ?? ''))?.[0];
  if (cert === '' || key === undefined) {
    return undefined;
  }
  return {cert: `${cert}\n`, key: `${key}\n`};
}

function checkIsRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
