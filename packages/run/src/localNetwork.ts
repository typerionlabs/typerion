/*
 * Whether a URL reaches this machine or its local network: by address, by a `localhost` name, or by a
 * public name whose DNS answers include such an address. A run checks every request a notebook makes
 * against this, so its code reaches the web but not the machine it runs on.
 */

import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';

/*
 * Types.
 */

/** Every address a host name resolves to. */
export type ResolveHost = (hostname: string) => Promise<readonly string[]>;

/**
 * Why a run refused a host's requests: it is on this machine or its local network, or its name
 * couldn't be resolved to check that it isn't.
 */
export type HostRefusal = 'local-address' | 'unresolved';

/** A host whose requests a run refused, and why. */
export type RefusedHost = {readonly host: string; readonly reason: HostRefusal};

/*
 * Constants.
 */

/** Names that always mean this machine. */
const LOOPBACK_NAME = /^(localhost|.+\.localhost)$/;

/**
 * IPv4 addresses on this machine or its local network, or that no public host has, as dotted
 * prefixes: `0/8`, `10/8`, `127/8`, `169.254/16`, `172.16/12`, `192.168/16`, the shared `100.64/10`
 * that tailnets assign from, and multicast and reserved `224/3`, broadcast included.
 */
const PRIVATE_IPV4 =
  /^(0|10|127)\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^(22[4-9]|2[3-5]\d)\./;

/** The first six groups of each IPv6 form whose last two carry an IPv4 address. */
const IPV4_CARRIERS: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0xffff],
  [0, 0, 0, 0, 0xffff, 0],
  [0x64, 0xff9b, 0, 0, 0, 0]
];

/** How long a name may take to resolve before its requests are refused rather than held. */
const LOOKUP_TIMEOUT_MS = 5000;

/*
 * Helpers.
 */

/**
 * A check for one run: why a URL outside `allowed` is refused, or `undefined` when it isn't. Each name
 * is resolved once per check, so a notebook that fetches one host many times pays one lookup, and a
 * slow lookup runs once however many requests wait on it. A name that fails to resolve is refused,
 * since the browser's own resolver may still answer it.
 */
export function createLocalNetworkCheck(
  allowed: readonly string[],
  resolve: ResolveHost = resolveWithSystem
): (url: URL) => Promise<HostRefusal | undefined> {
  const answers = new Map<string, Promise<HostRefusal | undefined>>();
  return async url => {
    if (allowed.includes(url.origin)) {
      return undefined;
    }
    // A trailing dot names the same host, as `localhost.` does.
    const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (LOOPBACK_NAME.test(host) || (isIP(host) !== 0 && checkIsLocalAddress(host))) {
      return 'local-address';
    }
    if (isIP(host) !== 0) {
      return undefined;
    }
    const known = answers.get(host);
    if (known !== undefined) {
      return known;
    }
    const answer = resolve(host).then(
      addresses => (addresses.some(checkIsLocalAddress) ? 'local-address' : undefined),
      () => 'unresolved' as const
    );
    answers.set(host, answer);
    return answer;
  };
}

function checkIsLocalAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    return PRIVATE_IPV4.test(address);
  }
  return version === 6 && checkIsLocalIpv6(address);
}

/**
 * Unique-local, link-local, site-local and multicast addresses, and any form that carries a local IPv4
 * address inside, loopback and unspecified included.
 */
function checkIsLocalIpv6(address: string): boolean {
  const groups = expandIpv6(address);
  const inside = readIpv4Inside(groups);
  if (inside !== undefined) {
    return PRIVATE_IPV4.test(inside);
  }
  const [first = 0, second = 0, third = 0] = groups;
  // NAT64's local-use `64:ff9b:1::/48` may place its IPv4 address anywhere, so all of it is refused.
  const isLocalNat64 = first === 0x64 && second === 0xff9b && third === 1;
  return isLocalNat64 || (first >= 0xfc00 && first <= 0xfdff) || first >= 0xfe80;
}

/**
 * The IPv4 address an IPv6 address carries: in `::/96`, mapped `::ffff:0:0/96` and translated
 * `::ffff:0:0:0/96`, in NAT64's `64:ff9b::/96`, and in 6to4's `2002::/16`.
 */
function readIpv4Inside(groups: readonly number[]): string | undefined {
  const [first = 0, second = 0, third = 0] = groups;
  if (first === 0x2002) {
    return formatIpv4(second, third);
  }
  const isCarrier = IPV4_CARRIERS.some(carrier => carrier.every((group, index) => groups[index] === group));
  return isCarrier ? formatIpv4(groups[6] ?? 0, groups[7] ?? 0) : undefined;
}

/** A valid IPv6 address's eight groups, with `::` filled in and a dotted IPv4 tail as two groups. */
function expandIpv6(address: string): readonly number[] {
  const bare = address.split('%', 1)[0] ?? '';
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(bare);
  const hex = dotted === null ? bare : `${dotted[1]}${formatIpv4AsGroups(dotted[2] ?? '')}`;
  const [head = '', tail] = hex.split('::');
  const front = readGroups(head);
  if (tail === undefined) {
    return front;
  }
  const back = readGroups(tail);
  return [...front, ...Array.from({length: 8 - front.length - back.length}, () => 0), ...back];
}

function readGroups(part: string): readonly number[] {
  return part === '' ? [] : part.split(':').map(group => Number.parseInt(group, 16));
}

function formatIpv4AsGroups(dotted: string): string {
  const [a = 0, b = 0, c = 0, d = 0] = dotted.split('.').map(Number);
  return `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
}

function formatIpv4(high: number, low: number): string {
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

/**
 * A lookup that times out keeps running, since Node can't cancel one, and holds a thread-pool slot
 * until the system gives up on it.
 * @throws When the name doesn't resolve, or takes longer than `LOOKUP_TIMEOUT_MS`.
 */
async function resolveWithSystem(hostname: string): Promise<readonly string[]> {
  const timeout = delay(LOOKUP_TIMEOUT_MS, undefined, {ref: false}).then(() => {
    throw new Error(`Looking up ${hostname} took too long.`);
  });
  const answers = await Promise.race([lookup(hostname, {all: true, verbatim: true}), timeout]);
  return answers.map(answer => answer.address);
}
