import {afterEach, expect, test, vi} from 'vite-plus/test';

import {createRuntimeHost} from '#/createRuntimeHost.ts';
import {FRAME_PING_MS, FRAME_SILENCE_MS} from '#/frameLiveness.ts';
import {RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {RuntimeMessage} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const SANDBOX_ORIGIN = 'http://runtime.example.test';

/*
 * Tests.
 */

afterEach(() => vi.useRealTimers());

test('the host loses executing frame bodies, not finished cells or worker lanes', () => {
  vi.useFakeTimers();
  const runtime = createHost();
  try {
    const runId = runtime.host.run([
      {name: 'done', javascript: ''},
      {name: 'lost', javascript: ''},
      {name: 'python', language: 'python', source: ''},
      {name: 'r', language: 'r', source: ''},
      {name: 'sql', language: 'sql', javascript: ''}
    ]);
    runtime.post({type: 'ready'});
    for (const name of ['done', 'lost', 'python', 'r', 'sql']) {
      runtime.post({type: 'cell-started', runId, name});
    }
    runtime.post({type: 'cell-finished', runId, name: 'done', durationMs: 1, exports: [], controls: []});
    vi.advanceTimersByTime(3 * FRAME_SILENCE_MS);
    expect(runtime.lost.mock.calls).toEqual([[['lost']]]);
  } finally {
    runtime.host.dispose();
  }
});

test('schema-checked pong answers keep the admitted frame alive without reaching consumers', () => {
  vi.useFakeTimers();
  const runtime = createHost();
  try {
    const runId = runtime.host.run([{name: 'running', javascript: ''}]);
    runtime.post({type: 'ready'});
    runtime.post({type: 'cell-started', runId, name: 'running'});
    for (let elapsed = 0; elapsed < 3 * FRAME_SILENCE_MS; elapsed += FRAME_PING_MS) {
      vi.advanceTimersByTime(FRAME_PING_MS);
      runtime.post({type: 'pong'});
    }
    expect(runtime.lost).not.toHaveBeenCalled();
    expect(runtime.receive.mock.calls.map(([message]) => message.type)).toEqual(['ready', 'cell-started']);
  } finally {
    runtime.host.dispose();
  }
});

test('a host with no runtime files origin never tells its runtime to ask for one', () => {
  const runtime = createHost();
  try {
    expect(new URL(runtime.frame.src).searchParams.has('runtime-files')).toBe(false);
  } finally {
    runtime.host.dispose();
  }
});

test("a host with a runtime files origin answers its runtime's request with a port, transferred", async () => {
  const {port1, port2} = new MessageChannel();
  const openRuntimeFilesPort = vi.fn(async () => port1);
  const runtime = createHost({openRuntimeFilesPort});
  try {
    expect(new URL(runtime.frame.src).searchParams.get('runtime-files')).toBe('shared');
    runtime.post({type: 'request-runtime-files'});
    await vi.waitFor(() => expect(runtime.contentWindow.postMessage).toHaveBeenCalled());
    expect(runtime.contentWindow.postMessage).toHaveBeenCalledWith(
      {channel: RUNTIME_CHANNEL, type: 'runtime-files', port: port1},
      {targetOrigin: SANDBOX_ORIGIN, transfer: [port1]}
    );
    expect(openRuntimeFilesPort).toHaveBeenCalledTimes(1);
  } finally {
    runtime.host.dispose();
    port1.close();
    port2.close();
  }
});

test('a host opens one port for its runtime, and answers a later request, which notebook code can send, with none', async () => {
  const {port1, port2} = new MessageChannel();
  const openRuntimeFilesPort = vi.fn(async () => port1);
  const runtime = createHost({openRuntimeFilesPort});
  try {
    runtime.post({type: 'request-runtime-files'});
    runtime.post({type: 'request-runtime-files'});
    await vi.waitFor(() => expect(runtime.contentWindow.postMessage).toHaveBeenCalledTimes(2));
    expect(openRuntimeFilesPort).toHaveBeenCalledTimes(1);
    expect(runtime.contentWindow.postMessage).toHaveBeenCalledWith(
      {channel: RUNTIME_CHANNEL, type: 'runtime-files'},
      {targetOrigin: SANDBOX_ORIGIN, transfer: []}
    );
  } finally {
    runtime.host.dispose();
    port1.close();
    port2.close();
  }
});

test('a host disposed while its port opens closes the port instead of sending it', async () => {
  const {port1, port2} = new MessageChannel();
  const opening = {resolve: (_port: MessagePort): void => undefined};
  const runtime = createHost({
    openRuntimeFilesPort: () =>
      new Promise(resolve => {
        opening.resolve = resolve;
      })
  });
  const close = vi.spyOn(port1, 'close');
  runtime.post({type: 'request-runtime-files'});
  runtime.host.dispose();
  opening.resolve(port1);
  await vi.waitFor(() => expect(close).toHaveBeenCalled());
  expect(runtime.contentWindow.postMessage).not.toHaveBeenCalledWith(
    expect.objectContaining({type: 'runtime-files'}),
    expect.anything()
  );
  port2.close();
});

test('a host warns when a runtime file came from its CDN, naming the file and why', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const runtime = createHost({openRuntimeFilesPort: async () => undefined});
  try {
    runtime.post({type: 'runtime-file-fallback', key: 'webr/R.wasm', reason: 'no answer within 2000 ms'});
    expect(warn).toHaveBeenCalledWith(
      'webr/R.wasm came from its CDN, since the runtime files origin failed: no answer within 2000 ms'
    );
  } finally {
    runtime.host.dispose();
    warn.mockRestore();
  }
});

/*
 * Helpers.
 */

/** @sideEffect Listens to synthetic frame messages through the real host boundary. */
function createHost(options: {readonly openRuntimeFilesPort?: () => Promise<MessagePort | undefined>} = {}) {
  const contentWindow = {postMessage: vi.fn()};
  const frame = {contentWindow, setAttribute: vi.fn(), src: ''} as unknown as HTMLIFrameElement;
  const lost = vi.fn();
  const receive = vi.fn<(message: RuntimeMessage) => void>();
  const subscribe = vi.spyOn(window, 'addEventListener');
  const host = createRuntimeHost(frame, SANDBOX_ORIGIN, receive, {
    theme: 'light',
    readDataFile: async () => ({kind: 'refused', message: 'No stored files.'}),
    onFrameLost: lost,
    ...options
  });
  const listener = subscribe.mock.calls.find(([type]) => type === 'message')?.[1];
  subscribe.mockRestore();
  if (typeof listener !== 'function') {
    throw new Error('The host must listen for runtime messages.');
  }
  return {
    host,
    frame,
    contentWindow,
    lost,
    receive,
    post: (message: object) => {
      listener.call(window, {
        isTrusted: true,
        origin: SANDBOX_ORIGIN,
        source: contentWindow,
        data: {channel: RUNTIME_CHANNEL, event: {channel: RUNTIME_CHANNEL, ...message}}
      } as unknown as MessageEvent);
    }
  };
}
