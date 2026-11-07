/*
 * The tailnet's way in to a dev server that listens on the loopback alone. A proxy listens on this
 * machine's Tailscale addresses, and only those, at the server's own port, and hands each request to
 * `127.0.0.1` at that port unchanged, so no other network reaches it and the server learns the name it
 * was asked for from the `Host` header.
 *
 * With Tailscale's certificate it speaks TLS, and HTTP/2 to a browser that offers it. A dev page loads
 * hundreds of unbundled modules, and over HTTP/1.1 they queue six at a time, a round trip each. Any
 * other connection, a WebSocket among them, is piped to the server byte for byte. Vite's HMR socket stays
 * HTTP/1.1 that way, since a browser opens a WebSocket on its own connection when the server doesn't
 * offer one over HTTP/2. Without a certificate it pipes plain TCP.
 */

import {Agent, request as httpRequest} from 'node:http';
import type {IncomingHttpHeaders, OutgoingHttpHeaders} from 'node:http';
import {createServer as createHttp2Server} from 'node:http2';
import type {IncomingHttpHeaders as Http2Headers, ServerHttp2Stream} from 'node:http2';
import {connect, createServer as createTcpServer} from 'node:net';
import type {Server, Socket} from 'node:net';
import {pipeline} from 'node:stream';
import {createServer as createTlsServer} from 'node:tls';

import type {TlsCredentials} from '#/tailnet/tailscale.ts';

/*
 * Constants.
 */

/** Where the dev servers listen, and the proxy hands every request. */
export const LOOPBACK_ADDRESS = '127.0.0.1';

const HTTP2_PROTOCOL = 'h2';

/** What the proxy offers a browser, in order of preference. */
const ALPN_PROTOCOLS = [HTTP2_PROTOCOL, 'http/1.1'];

/** What the proxy answers when the dev server behind it fails to. */
const BAD_GATEWAY = 502;

/** Headers that describe one HTTP/1.1 connection, which HTTP/2 forbids in a response. */
const HOP_BY_HOP_HEADERS: ReadonlySet<string> = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'transfer-encoding',
  'upgrade'
]);

/*
 * Helpers.
 */

/**
 * A proxy on each of `addresses` at `port`, to the loopback's server at `port`, over TLS with
 * `credentials`, or plain without. Answers how to stop it. A failure once it listens, such as running
 * out of file descriptors, goes to `report` rather than ending the process.
 * @sideEffect Listens on the network.
 * @throws When an address can't be listened on, once every proxy it started is stopped.
 */
export async function startTailnetProxy(options: {
  readonly addresses: readonly string[];
  readonly port: number;
  readonly credentials: TlsCredentials | undefined;
  readonly report: (line: string) => void;
}): Promise<() => Promise<void>> {
  const {addresses, port, credentials, report} = options;
  const sockets = new Set<Socket>();
  const servers: Server[] = [];
  const stop = async (): Promise<void> => {
    for (const socket of sockets) {
      socket.destroy();
    }
    await Promise.all(servers.map(server => new Promise(closed => server.close(closed))));
  };
  try {
    for (const address of addresses) {
      const server = credentials === undefined ? createPlainProxy(port) : createTlsProxy(credentials, port);
      server.on('connection', (socket: Socket) => {
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      });
      servers.push(server);
      await listen(server, address, port);
      server.on('error', (error: Error) =>
        report(`The tailnet's proxy at ${address}:${port} failed: ${error.message}`)
      );
    }
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

/**
 * The HTTP/1.1 headers for an HTTP/2 request: its fields, and its `:authority` as `host`, which the dev
 * servers check.
 */
export function computeUpstreamHeaders(headers: Http2Headers): OutgoingHttpHeaders {
  const upstream: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!name.startsWith(':') && value !== undefined) {
      upstream[name] = value;
    }
  }
  upstream.host = headers[':authority'] ?? headers.host;
  return upstream;
}

/** An upstream response's headers, less those HTTP/2 forbids, which only describe an HTTP/1.1 connection. */
export function computeDownstreamHeaders(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const named = new Set(
    String(headers.connection ?? '')
      .split(',')
      .map(name => name.trim().toLowerCase())
  );
  const downstream: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!HOP_BY_HOP_HEADERS.has(name) && !named.has(name) && value !== undefined) {
      downstream[name] = value;
    }
  }
  return downstream;
}

/** A TCP server that pipes each connection to the loopback's server at `port`. */
function createPlainProxy(port: number): Server {
  return createTcpServer(client => pipeToLoopback(client, port));
}

/**
 * A TLS server that sends each HTTP/2 connection's streams to the loopback's server at `port`, and pipes
 * any other connection to it.
 */
function createTlsProxy(credentials: TlsCredentials, port: number): Server {
  const agent = new Agent({keepAlive: true});
  const http2Server = createHttp2Server();
  http2Server.on('stream', (stream, headers) => forwardStream(stream, headers, port, agent));
  const server = createTlsServer({...credentials, ALPNProtocols: ALPN_PROTOCOLS}, client => {
    if (client.alpnProtocol === HTTP2_PROTOCOL) {
      http2Server.emit('connection', client);
      return;
    }
    pipeToLoopback(client, port);
  });
  server.once('close', () => agent.destroy());
  return server;
}

/** @sideEffect Connects to the loopback, and closes each side when the other closes or fails. */
function pipeToLoopback(client: Socket, port: number): void {
  const upstream = connect(port, LOOPBACK_ADDRESS);
  client.pipe(upstream).pipe(client);
  // A socket closes after it fails, so each side's `close` covers both.
  client.on('error', () => undefined).once('close', () => upstream.destroy());
  upstream.on('error', () => undefined).once('close', () => client.destroy());
}

/**
 * Sends one HTTP/2 stream's request to the loopback's server and streams its answer back. A failed
 * upstream answers 502, and a stream the browser drops cancels its request.
 * @sideEffect Network I/O.
 */
function forwardStream(stream: ServerHttp2Stream, headers: Http2Headers, port: number, agent: Agent): void {
  const request = httpRequest(
    {
      host: LOOPBACK_ADDRESS,
      port,
      method: headers[':method'],
      path: headers[':path'],
      headers: computeUpstreamHeaders(headers),
      agent
    },
    response => {
      if (stream.destroyed) {
        response.destroy();
        return;
      }
      stream.respond({
        ':status': response.statusCode ?? BAD_GATEWAY,
        ...computeDownstreamHeaders(response.headers)
      });
      // An upstream that dies mid-answer fails the pipeline, which resets the stream, so the browser
      // sees a failed request rather than one that never ends.
      pipeline(response, stream, () => undefined);
    }
  );
  request.on('error', () => {
    if (stream.headersSent || stream.destroyed) {
      stream.destroy();
      return;
    }
    stream.respond({':status': BAD_GATEWAY});
    stream.end();
  });
  // A stream the browser resets fails, which must not end the proxy.
  stream.on('error', () => request.destroy());
  stream.on('aborted', () => request.destroy());
  stream.pipe(request);
}

/** @sideEffect Listens on `address:port`. */
function listen(server: Server, address: string, port: number): Promise<void> {
  return new Promise((listening, failing) => {
    server.once('error', failing);
    server.listen(port, address, () => {
      server.off('error', failing);
      listening();
    });
  });
}
