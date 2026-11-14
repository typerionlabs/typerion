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

/*
 * Helpers.
 */

/** @sideEffect Listens to synthetic frame messages through the real host boundary. */
function createHost() {
  const contentWindow = {postMessage: vi.fn()};
  const frame = {contentWindow, setAttribute: vi.fn(), src: ''} as unknown as HTMLIFrameElement;
  const lost = vi.fn();
  const receive = vi.fn<(message: RuntimeMessage) => void>();
  const subscribe = vi.spyOn(window, 'addEventListener');
  const host = createRuntimeHost(frame, SANDBOX_ORIGIN, receive, {
    theme: 'light',
    readDataFile: async () => ({kind: 'refused', message: 'No stored files.'}),
    onFrameLost: lost
  });
  const listener = subscribe.mock.calls.find(([type]) => type === 'message')?.[1];
  subscribe.mockRestore();
  if (typeof listener !== 'function') {
    throw new Error('The host must listen for runtime messages.');
  }
  return {
    host,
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
