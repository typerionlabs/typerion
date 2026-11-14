import {useRef} from 'react';
import {afterEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {createDeferred} from '#/async.fixture.ts';
import {EditorPlaceProvider} from '#/EditorPlaceProvider.tsx';
import type {EditorPlace} from '#/EditorPlaceProvider.tsx';
import {createMemoryHost, OTHER_ID, SAMPLE_ID} from '#/host.fixture.ts';
import {useCellAnchor} from '#/lib/cellAnchor.ts';
import {followLeavingPage} from '#/lib/leavingPage.ts';
import type {NotebookStore} from '#/types/host.ts';
import {DESKTOP_WIDTH, resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const KEY = 'editor-place-test:sample';
const OTHER_KEY = 'editor-place-test:other';
const ORIGINAL_ADDRESS = location.href;
const VIEWPORT_HEIGHT = 500;
const CELL_HEIGHT = 700;
const PARTIAL_OFFSET = 48;
const DEPARTURE_SHRINK_PX = 16;
const SAVED_PLACE = JSON.stringify({cellName: 'second', offset: -PARTIAL_OFFSET} satisfies EditorPlace);

/*
 * Tests.
 */

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.removeItem(KEY);
  sessionStorage.removeItem(OTHER_KEY);
  history.replaceState(undefined, '', ORIGINAL_ADDRESS);
  window.scrollTo(0, 0);
});

test('pagehide saves a partially visible cell and a delayed remount restores it despite an unrelated fragment', async () => {
  await resizeViewport(DESKTOP_WIDTH, VIEWPORT_HEIGHT);
  const store = createMemoryHost({sandboxOrigin: 'http://memory.localhost'}).store;
  const first = await render(
    <Notebook store={store} storageKey={KEY} cells={['first', 'second', 'third']} />
  );
  const second = first.getByRole('article', {name: 'Cell second'}).element();
  window.scrollTo(0, window.scrollY + second.getBoundingClientRect().top + PARTIAL_OFFSET);
  const offset = second.getBoundingClientRect().top;
  expect(offset).toBeLessThan(0);
  expect(second.getBoundingClientRect().bottom).toBeGreaterThan(0);
  await paint();

  window.dispatchEvent(new Event('pagehide'));
  expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toEqual({cellName: 'second', offset});
  await first.unmount();
  window.scrollTo(0, 0);
  history.replaceState(undefined, '', '#introduction');

  const reloaded = await render(<Notebook store={store} storageKey={KEY} cells={['first', 'third']} />);
  expect(sessionStorage.getItem(KEY)).not.toBeNull();
  expect(window.scrollY).toBe(0);
  await reloaded.rerender(<Notebook store={store} storageKey={KEY} cells={['first', 'second', 'third']} />);
  const restored = reloaded.getByRole('article', {name: 'Cell second'}).element();
  expect(restored.getBoundingClientRect().top).toBeCloseTo(offset, 0);
  expect(sessionStorage.getItem(KEY)).toBeNull();

  window.scrollTo(0, 0);
  await reloaded.rerender(<Notebook store={store} storageKey={KEY} cells={['first', 'second', 'third']} />);
  expect(window.scrollY).toBe(0);
});

test.each([
  {layout: 'block', phase: 'visible'},
  {layout: 'block', phase: 'departure'},
  // A loaded machine paints the departing layout before `pagehide`.
  {layout: 'block', phase: 'slow departure'},
  {layout: 'contents', phase: 'visible'}
] as const)(
  '$layout hosts save the last painted place after a $phase layout change',
  async ({layout, phase}) => {
    await resizeViewport(DESKTOP_WIDTH, VIEWPORT_HEIGHT);
    const store = createMemoryHost({sandboxOrigin: 'http://memory.localhost'}).store;
    const screen = await render(
      <Notebook store={store} storageKey={KEY} cells={['first', 'second', 'third']} />
    );
    (screen.getByRole('main').element() as HTMLElement).style.display = layout;
    const first = screen.getByRole('article', {name: 'Cell first'}).element() as HTMLElement;
    const second = screen.getByRole('article', {name: 'Cell second'}).element();
    window.scrollTo(0, window.scrollY + second.getBoundingClientRect().top + PARTIAL_OFFSET);
    await paint();
    const before = second.getBoundingClientRect().top;
    if (phase === 'slow departure') {
      onTestFinished(followLeavingPage());
      window.dispatchEvent(new Event('beforeunload'));
      onTestFinished(() => {
        window.dispatchEvent(new Event('pageshow'));
      });
    }
    first.style.height = `${CELL_HEIGHT - DEPARTURE_SHRINK_PX}px`;
    if (phase !== 'departure') {
      await paint();
    }
    const expected = phase === 'visible' ? second.getBoundingClientRect().top : before;
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(sessionStorage.getItem(KEY) ?? 'null')).toEqual({cellName: 'second', offset: expected});
  }
);

test.each(['key', 'store', 'draft'] as const)(
  'a change of %s cannot restore a retiring pending cell',
  async changed => {
    await resizeViewport(DESKTOP_WIDTH, VIEWPORT_HEIGHT);
    const store = createMemoryHost({sandboxOrigin: 'http://memory.localhost'}).store;
    const otherStore = createMemoryHost({sandboxOrigin: 'http://memory.localhost'}).store;
    sessionStorage.setItem(KEY, SAVED_PLACE);
    const screen = await render(<Notebook store={store} storageKey={KEY} cells={['first', 'third']} />);
    expect(sessionStorage.getItem(KEY)).toBe(SAVED_PLACE);

    await screen.rerender(
      <Notebook
        store={changed === 'store' ? otherStore : store}
        storageKey={changed === 'key' ? OTHER_KEY : KEY}
        notebookId={changed === 'draft' ? OTHER_ID : SAMPLE_ID}
        cells={['first', 'second', 'third']}
      />
    );
    expect(window.scrollY).toBe(0);
    expect(sessionStorage.getItem(KEY)).toBe(SAVED_PLACE);
  }
);

test('a new key restores its own place instead of the previous pending place', async () => {
  await resizeViewport(DESKTOP_WIDTH, VIEWPORT_HEIGHT);
  const store = createMemoryHost({sandboxOrigin: 'http://memory.localhost'}).store;
  sessionStorage.setItem(KEY, SAVED_PLACE);
  sessionStorage.setItem(OTHER_KEY, JSON.stringify({cellName: 'third', offset: -PARTIAL_OFFSET}));
  const screen = await render(<Notebook store={store} storageKey={KEY} cells={['first', 'third']} />);
  expect(window.scrollY).toBe(0);

  await screen.rerender(
    <Notebook store={store} storageKey={OTHER_KEY} cells={['first', 'second', 'third']} />
  );
  const target = screen.getByRole('article', {name: 'Cell third'}).element();
  expect(target.getBoundingClientRect().top).toBeCloseTo(-PARTIAL_OFFSET, 0);
  expect(sessionStorage.getItem(KEY)).toBe(SAVED_PLACE);
  expect(sessionStorage.getItem(OTHER_KEY)).toBeNull();
});

test('a linked cell takes precedence over a saved place even when it mounts later', async () => {
  await resizeViewport(DESKTOP_WIDTH, VIEWPORT_HEIGHT);
  const store = createMemoryHost({sandboxOrigin: 'http://memory.localhost'}).store;
  sessionStorage.setItem(KEY, SAVED_PLACE);
  history.replaceState(undefined, '', '#cell-third');
  const screen = await render(<Notebook store={store} storageKey={KEY} cells={['first', 'second']} />);
  expect(window.scrollY).toBe(0);
  expect(sessionStorage.getItem(KEY)).toBe(SAVED_PLACE);

  await screen.rerender(<Notebook store={store} storageKey={KEY} cells={['first', 'second', 'third']} />);
  const linked = screen.getByRole('article', {name: 'Cell third'}).element();
  expect(window.scrollY).toBeGreaterThan(0);
  expect(linked.getBoundingClientRect().top).toBeCloseTo(0, 0);
  expect(sessionStorage.getItem(KEY)).toBe(SAVED_PLACE);
});

test('an omitted key and blocked storage leave scrolling usable without restoring a stale place', async () => {
  await resizeViewport(DESKTOP_WIDTH, VIEWPORT_HEIGHT);
  const store = createMemoryHost({sandboxOrigin: 'http://memory.localhost'}).store;
  sessionStorage.setItem(KEY, SAVED_PLACE);
  const noKey = await render(<Notebook store={store} cells={['first', 'second', 'third']} />);
  expect(window.scrollY).toBe(0);
  const second = noKey.getByRole('article', {name: 'Cell second'}).element();
  window.scrollTo(0, window.scrollY + second.getBoundingClientRect().top);
  expect(window.scrollY).toBeGreaterThan(0);
  window.dispatchEvent(new Event('pagehide'));
  expect(sessionStorage.getItem(KEY)).toBe(SAVED_PLACE);
  await noKey.unmount();
  window.scrollTo(0, 0);

  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage is blocked', 'SecurityError');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage is blocked', 'SecurityError');
  });
  const blocked = await render(
    <Notebook store={store} storageKey={KEY} cells={['first', 'second', 'third']} />
  );
  expect(window.scrollY).toBe(0);
  const target = blocked.getByRole('article', {name: 'Cell second'}).element();
  window.scrollTo(0, window.scrollY + target.getBoundingClientRect().top);
  expect(window.scrollY).toBeGreaterThan(0);
  window.dispatchEvent(new Event('pagehide'));
  expect(target.getBoundingClientRect().top).toBeCloseTo(0, 0);
});

/*
 * Helpers.
 */

/** @sideEffect Waits until the browser has laid out a visible frame. */
async function paint(): Promise<void> {
  const painted = createDeferred<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => painted.resolve()));
  await painted.promise;
}

function Notebook({
  store,
  storageKey,
  notebookId = SAMPLE_ID,
  cells
}: {
  readonly store: NotebookStore;
  readonly storageKey?: string;
  readonly notebookId?: string;
  readonly cells: readonly string[];
}) {
  const root = useRef<HTMLElement>(null);
  return (
    <main ref={root} style={{overflowAnchor: 'none'}}>
      <EditorPlaceProvider storageKey={storageKey} store={store} notebookId={notebookId} root={root}>
        {cells.map(name => (
          <Cell key={name} name={name} />
        ))}
        <div style={{height: '100vh'}} />
      </EditorPlaceProvider>
    </main>
  );
}

function Cell({name}: {readonly name: string}) {
  const anchor = useCellAnchor<HTMLElement>(name);
  return <article {...anchor} aria-label={`Cell ${name}`} style={{height: CELL_HEIGHT}} />;
}
