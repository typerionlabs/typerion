import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {createBarrier} from '#/barrier.fixture.ts';
import {createStyleMirror} from '#/sandbox/packageStyles.ts';

/*
 * Constants.
 */

const VIEW_OWN_CSS = 'body { margin: 0px; }';

/** Each test's frames, removed after it. */
const frames: HTMLIFrameElement[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const frame of frames.splice(0)) {
    frame.remove();
  }
});

describe('createStyleMirror', () => {
  test("a package's style element reaches a view ahead of the view's own styles, so the cell's CSS wins", async () => {
    const runtime = addDocument();
    const view = addDocument();
    const own = view.createElement('style');
    own.textContent = VIEW_OWN_CSS;
    view.head.append(own);
    createStyleMirror(runtime).attach(view);

    const style = runtime.createElement('style');
    style.textContent = '.chart { color: red; }';
    runtime.head.append(style);
    await waitForMirror(view, ['.chart { color: red; }', VIEW_OWN_CSS]);

    expect(readHeadStyles(view)).toEqual(['.chart { color: red; }', VIEW_OWN_CSS]);
  });

  test('rules a package inserts or adopts through the CSSOM reach a view, already attached or attached later', async () => {
    const runtime = addDocument();
    const early = addDocument();
    const mirror = createStyleMirror(runtime);
    mirror.attach(early);

    const style = runtime.createElement('style');
    runtime.head.append(style);
    style.sheet?.insertRule('.inserted { color: blue; }');
    const adopted = new (runtime.defaultView as Window & typeof globalThis).CSSStyleSheet();
    adopted.replaceSync('.adopted { color: green; }');
    runtime.adoptedStyleSheets = [adopted];
    await waitForMirror(early, ['.inserted { color: blue; }\n.adopted { color: green; }']);
    const late = addDocument();
    mirror.attach(late);

    const expected = ['.inserted { color: blue; }\n.adopted { color: green; }'];
    expect([readHeadStyles(early), readHeadStyles(late)]).toEqual([expected, expected]);
  });

  test('a detached document receives no later styles while the other views stay in step', async () => {
    const runtime = addDocument();
    const gone = addDocument();
    const kept = addDocument();
    const mirror = createStyleMirror(runtime);
    mirror.attach(gone);
    mirror.attach(kept);

    mirror.detach(gone);
    const style = runtime.createElement('style');
    style.textContent = '.later { color: blue; }';
    runtime.head.append(style);
    await waitForMirror(kept, ['.later { color: blue; }']);

    expect(readHeadStyles(gone)).toEqual([]);
    expect(readHeadStyles(kept)).toEqual(['.later { color: blue; }']);
  });
});

describe('createStyleMirror, keeping views still', () => {
  test("copies nothing for a change to the page's other nodes, and keeps a held link as it is", async () => {
    const runtime = addDocument();
    const view = addDocument();
    createStyleMirror(runtime).attach(view);
    const link = runtime.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'data:text/css,.linked{color:red}';
    runtime.head.append(link);
    await vi.waitFor(() => expect(Boolean(view.head.querySelector('link')?.sheet)).toBe(true));
    const mirrored = view.head.querySelector('link');
    const writes: MutationRecord[] = [];
    new MutationObserver(records => writes.push(...records)).observe(view.head, {
      childList: true,
      subtree: true,
      characterData: true
    });

    runtime.body.append(runtime.createElement('div'));
    await Promise.resolve();
    const style = runtime.createElement('style');
    style.textContent = '.later { color: blue; }';
    runtime.head.append(style);
    await waitForMirror(view, ['.later { color: blue; }']);

    expect(view.head.querySelector('link')).toBe(mirrored);
    expect(writes.flatMap(record => [...record.removedNodes])).toEqual([]);
    expect(readHeadStyles(view)).toEqual(['.later { color: blue; }']);
  });

  test('writes nothing more into a view whose frame has left the page', async () => {
    const runtime = addDocument();
    const view = addDocument();
    const mirror = createStyleMirror(runtime);
    mirror.attach(view);
    const style = runtime.createElement('style');
    style.textContent = '.first { color: red; }';
    runtime.head.append(style);
    await waitForMirror(view, ['.first { color: red; }']);

    frames.splice(frames.indexOf(frames[1] as HTMLIFrameElement), 1)[0]?.remove();
    style.textContent = '.second { color: blue; }';
    await waitForMirror(view, ['.first { color: red; }']);

    expect(readHeadStyles(view)).toEqual(['.first { color: red; }']);
  });
});

/*
 * Helpers.
 */

/** @sideEffect Adds a same-origin frame to the page, removed after the test. */
function addDocument(): Document {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  frames.push(frame);
  const frameDocument = frame.contentDocument;
  if (frameDocument === null) {
    throw new Error('A frame on the page has a document.');
  }
  return frameDocument;
}

/** Waits for the mirror's observable styles after mutation delivery. */
async function waitForMirror(target: Document, expected: readonly string[]): Promise<void> {
  const turn = createBarrier<void>();
  queueMicrotask(() => turn.resolve());
  await turn.promise;
  await vi.waitFor(() => expect(readHeadStyles(target)).toEqual(expected));
}

function readHeadStyles(target: Document): readonly string[] {
  return [...target.head.querySelectorAll('style')].map(style => style.textContent);
}
