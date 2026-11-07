import {createServer, request} from 'node:http';
import type {Server} from 'node:http';
import {connect as connectHttp2} from 'node:http2';
import type {AddressInfo} from 'node:net';

import {afterEach, describe, expect, test} from 'vitest';

import {computeDownstreamHeaders, computeUpstreamHeaders, startTailnetProxy} from '#/tailnet/tailnetProxy.ts';
import {TEST_CERT, TEST_KEY} from '#/tailnet/testCertificate.fixture.ts';

/*
 * Types.
 */

/** What an HTTP/2 client got for one request: its status and body, or how its stream ended. */
type Http2Answer =
  | {readonly kind: 'answered'; readonly status: number; readonly body: string}
  | {readonly kind: 'reset'};

/*
 * Constants.
 */

/** The proxy's stand-in for a Tailscale address: one apart from the loopback's `127.0.0.1`. */
const PROXY_ADDRESS = '::1';

/** Documentation's own address, which no machine has, so listening on it fails. */
const ABSENT_ADDRESS = '192.0.2.1';

const TAILNET_HOST = 'mac.tail1234.ts.net';

/** The upstream path that starts an answer and then drops its connection. */
const DYING_PATH = '/dies';

/** Longer than any answer here takes, so a hung stream fails the test rather than stalling it. */
const ANSWER_TIMEOUT_MS = 5000;

const cleanups: (() => Promise<void>)[] = [];

const canListenOnProxyAddress = await checkCanListen(PROXY_ADDRESS);

/*
 * Tests.
 */

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()));
});

test("an HTTP/2 request's authority is the upstream's host, and no pseudo-header goes with it", () => {
  expect(
    computeUpstreamHeaders({
      ':method': 'GET',
      ':path': '/',
      ':authority': `${TAILNET_HOST}:5380`,
      accept: 'text/html'
    })
  ).toEqual({host: `${TAILNET_HOST}:5380`, accept: 'text/html'});
});

test('a response drops the headers that describe one HTTP/1.1 connection, and those it names', () => {
  expect(
    computeDownstreamHeaders({
      connection: 'keep-alive, x-trace',
      'keep-alive': 'timeout=5',
      'transfer-encoding': 'chunked',
      'x-trace': '1',
      'content-type': 'text/html'
    })
  ).toEqual({'content-type': 'text/html'});
});

// The proxy stands on `::1` beside the upstream on `127.0.0.1`. A machine with IPv6 off can't listen
// there, so these say why they're skipped rather than fail on the address.
describe.skipIf(!canListenOnProxyAddress)(
  `the proxy on ${PROXY_ADDRESS}, skipped where ${PROXY_ADDRESS} can't be listened on`,
  () => {
    test("a plain proxy hands a request to the loopback's server at its port, with the name it was asked", async () => {
      const port = await startUpstream();
      await startProxy(port, 'plain');
      expect(await requestHost(port, `${TAILNET_HOST}:${port}`)).toBe(`${TAILNET_HOST}:${port}`);
    });

    test('over TLS, an HTTP/2 request reaches the loopback with its authority as the host', async () => {
      const port = await startUpstream();
      await startProxy(port, 'tls');
      expect(await requestOverHttp2(port, '/')).toEqual({
        kind: 'answered',
        status: 200,
        body: `${TAILNET_HOST}:${port}`
      });
    });

    test('over TLS, an upstream that is down answers 502', async () => {
      const port = await startUpstream();
      await cleanups.pop()?.();
      await startProxy(port, 'tls');
      expect(await requestOverHttp2(port, '/')).toEqual({kind: 'answered', status: 502, body: ''});
    });

    test('over TLS, an upstream that dies mid-answer resets the stream rather than leave it hanging', async () => {
      const port = await startUpstream();
      await startProxy(port, 'tls');
      expect(await requestOverHttp2(port, DYING_PATH)).toEqual({kind: 'reset'});
    });

    test('an address that fails to listen stops the proxies already started, and throws', async () => {
      const port = await startUpstream();
      await expect(
        startTailnetProxy({
          addresses: [PROXY_ADDRESS, ABSENT_ADDRESS],
          port,
          credentials: undefined,
          report: failOnReport
        })
      ).rejects.toThrow();
      // The first address is free again, so a later start can take it.
      await startProxy(port, 'plain');
    });
  }
);

/*
 * Helpers.
 */

/**
 * A server on `127.0.0.1`, at a port the system picks, that answers each request with the `Host` it
 * was sent, or starts an answer at `DYING_PATH` and drops the connection. Answers its port.
 * @sideEffect Listens on the loopback.
 */
async function startUpstream(): Promise<number> {
  const server: Server = createServer((incoming, response) => {
    if (incoming.url === DYING_PATH) {
      response.writeHead(200, {'content-type': 'text/plain'});
      response.write('partial');
      setTimeout(() => incoming.socket.destroy(), 50);
      return;
    }
    response.end(incoming.headers.host);
  });
  await new Promise<void>(listening => server.listen(0, '127.0.0.1', listening));
  cleanups.push(() => {
    server.closeAllConnections();
    return new Promise(closed => server.close(() => closed()));
  });
  return (server.address() as AddressInfo).port;
}

/** @sideEffect Starts a proxy on `PROXY_ADDRESS` at `port`, stopped after the test. */
async function startProxy(port: number, transport: 'plain' | 'tls'): Promise<void> {
  const credentials = transport === 'tls' ? {cert: TEST_CERT, key: TEST_KEY} : undefined;
  const stop = await startTailnetProxy({addresses: [PROXY_ADDRESS], port, credentials, report: failOnReport});
  cleanups.push(stop);
}

/** @sideEffect Sends a plain HTTP/1.1 request to the proxy as `host`, and answers the body. */
function requestHost(port: number, host: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {host: PROXY_ADDRESS, port, path: '/', headers: {host}, agent: false},
      response => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }
    );
    outgoing.on('error', reject);
    outgoing.end();
  });
}

/**
 * Sends one HTTP/2 request to the TLS proxy, under the tailnet's name, and answers what came back.
 * @sideEffect Connects to the proxy.
 */
function requestOverHttp2(port: number, path: string): Promise<Http2Answer> {
  return new Promise((resolve, reject) => {
    const session = connectHttp2(`https://localhost:${port}`, {
      ca: TEST_CERT,
      lookup: (_hostname, _options, answer) => answer(null, [{address: PROXY_ADDRESS, family: 6}])
    });
    const timer = setTimeout(() => {
      session.destroy();
      reject(new Error(`No answer to ${path} in ${ANSWER_TIMEOUT_MS} ms.`));
    }, ANSWER_TIMEOUT_MS);
    const finish = (answer: Http2Answer): void => {
      clearTimeout(timer);
      session.close();
      resolve(answer);
    };
    session.on('error', () => undefined);
    const stream = session.request({':path': path, ':authority': `${TAILNET_HOST}:${port}`});
    const chunks: Buffer[] = [];
    const head = {status: 0};
    stream.on('response', headers => {
      head.status = Number(headers[':status']);
    });
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('error', () => undefined);
    stream.on('close', () => {
      if (stream.rstCode !== 0) {
        finish({kind: 'reset'});
        return;
      }
      finish({kind: 'answered', status: head.status, body: Buffer.concat(chunks).toString('utf8')});
    });
    stream.end();
  });
}

/** Whether this machine can listen on `address`, which a machine with IPv6 off can't for `::1`. */
async function checkCanListen(address: string): Promise<boolean> {
  const probe = createServer();
  try {
    await new Promise<void>((listening, failing) => {
      probe.once('error', failing);
      probe.listen(0, address, listening);
    });
  } catch {
    return false;
  }
  await new Promise(closed => probe.close(closed));
  return true;
}

function failOnReport(line: string): void {
  throw new Error(`The proxy reported a failure: ${line}`);
}
