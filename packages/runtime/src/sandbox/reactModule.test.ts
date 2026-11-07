import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {createCellFace} from '#/sandbox/cellFace.ts';
import {computeReactModuleSource, createReactModule} from '#/sandbox/reactModule.ts';
import type {ReactBindings} from '#/sandbox/reactModule.ts';
import {beginTracking, effect, signal} from '#/sandbox/signals.ts';
import type {ViewScope} from '#/sandbox/viewApi.ts';

/*
 * Types.
 */

type ReactComponent = new (props: {readonly children?: unknown}) => {
  readonly props: {readonly children?: unknown};
};

type React = {
  readonly createElement: (
    component: string | (() => unknown) | ReactComponent,
    props?: Readonly<Record<string, unknown>>,
    ...children: unknown[]
  ) => unknown;
  readonly useState: <T>(initial: T) => [T, (next: T) => void];
  readonly useEffect: (run: () => () => void, dependencies: readonly unknown[]) => void;
  readonly useSyncExternalStore: ReactBindings['useSyncExternalStore'];
  readonly Component: ReactComponent;
};

type ReactDom = {readonly flushSync: (run: () => void) => void};

type ReactClient = Pick<ReactBindings, 'createRoot'>;

/*
 * Constants.
 */

const REACT_URL = 'https://esm.sh/react@19.2.0?target=es2022';
const DOM_URL = 'https://esm.sh/react-dom@19.2.0?target=es2022';
const CLIENT_URL = 'https://esm.sh/react-dom@19.2.0/client?target=es2022';
const MODULE_LOAD_TIMEOUT_MS = 30_000;

const disposers = new Set<() => void>();

/*
 * Tests.
 */

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.clear();
});

describe('createReactModule', () => {
  test(
    'keeps hook state in one root, reads snapshots untracked, and releases every subscription with the run',
    async () => {
      const {react, dom, client} = await loadReact();
      const {api, element, dispose} = createRun();
      const source = signal(2);
      const reads = {count: 0};
      const tracked = {
        get: () => {
          reads.count += 1;
          return source.get();
        }
      };
      const lifecycle = {mounts: 0, unmounts: 0};
      function Counter() {
        const value = api.useSignal(tracked, react.useSyncExternalStore);
        const [clicks, setClicks] = react.useState(0);
        react.useEffect(() => {
          lifecycle.mounts += 1;
          return () => {
            lifecycle.unmounts += 1;
          };
        }, []);
        return react.createElement('button', {onClick: () => setClicks(clicks + 1)}, `${value}/${clicks}`);
      }
      const invalidate = vi.fn();
      const body = beginTracking(invalidate);
      dom.flushSync(() => api.mount(react.createElement(Counter), client.createRoot));
      body.end();
      disposers.add(body.dispose);
      expect(element.textContent).toBe('2/0');

      dom.flushSync(() => element.querySelector('button')?.click());
      dom.flushSync(() => api.mount(react.createElement(Counter), client.createRoot));
      expect(element.textContent).toBe('2/1');
      expect(lifecycle.mounts).toBe(1);

      source.set(7);
      await vi.waitFor(() => expect(element.textContent).toBe('7/1'));
      expect(invalidate).not.toHaveBeenCalled();

      dom.flushSync(dispose);
      expect(element.textContent).toBe('');
      expect(lifecycle.unmounts).toBe(1);
      const retiredReads = reads.count;
      source.set(9);
      await Promise.resolve();
      expect(reads.count).toBe(retiredReads);
      expect(() => api.mount('late render', client.createRoot)).toThrow('React run ended');
    },
    MODULE_LOAD_TIMEOUT_MS
  );

  test(
    'shows a retired-hook error in another live React root instead of a silent unsubscribed snapshot',
    async () => {
      const {react, dom, client} = await loadReact();
      const retired = createRun();
      const live = createRun();
      const source = signal(2);
      class Boundary extends react.Component {
        state = {error: undefined as Error | undefined};

        static getDerivedStateFromError(error: Error) {
          return {error};
        }

        render() {
          if (this.state.error !== undefined) {
            return react.createElement('p', {role: 'alert'}, this.state.error.message);
          }
          return this.props.children;
        }
      }
      function Consumer() {
        return react.createElement('p', undefined, retired.api.useSignal(source, react.useSyncExternalStore));
      }
      const render = () =>
        live.api.mount(
          react.createElement(Boundary, undefined, react.createElement(Consumer)),
          client.createRoot
        );
      dom.flushSync(render);
      expect(live.element.textContent).toBe('2');

      retired.dispose();
      source.set(7);
      dom.flushSync(render);

      expect(live.element.querySelector('[role="alert"]')?.textContent).toContain('A retired useSignal');
    },
    MODULE_LOAD_TIMEOUT_MS
  );

  test.each(['chart-first', 'React-first'] as const)(
    'refuses incompatible faces in either order: %s',
    async order => {
      const {dom, client} = await loadReact();
      const {api, face} = createRun();
      if (order === 'chart-first') {
        face.claim('chart', undefined);
        expect(() => api.mount('React', client.createRoot)).toThrow('already shows a chart');
        return;
      }
      dom.flushSync(() => api.mount('React', client.createRoot));
      expect(() => face.claim('chart', undefined)).toThrow('already shows a React view');
    },
    MODULE_LOAD_TIMEOUT_MS
  );

  test(
    'rejects a missing view, canvas shells and a first mount after the cell body ended',
    async () => {
      const {client} = await loadReact();
      const scope = createScope();
      const missing = createReactModule({binding: undefined, face: createCellFace(), scope});
      expect(() => missing.mount('React', client.createRoot)).toThrow('mount() needs a view');
      const canvas = createRun('canvas');
      expect(() => canvas.api.mount('React', client.createRoot)).toThrow('not a canvas');
      const ended = createRun();
      ended.face.end();
      expect(() => ended.api.mount('React', client.createRoot)).toThrow("at the cell's top level");
    },
    MODULE_LOAD_TIMEOUT_MS
  );
});

describe('computeReactModuleSource', () => {
  test.each(['react', 'react-dom/client'])('names the missing lock-pinned prerequisite %s', missing => {
    const packages = new Map([
      ['react', REACT_URL],
      ['react-dom/client', CLIENT_URL]
    ]);
    packages.delete(missing);
    expect(() => computeReactModuleSource('panel', 4, packages)).toThrow(
      `\`${missing}\` has no pinned module`
    );
  });
});

/*
 * Helpers.
 */

/** @sideEffect Loads the notebook's pinned React modules. */
async function loadReact() {
  const [react, dom, client] = await Promise.all([
    import(/* @vite-ignore */ REACT_URL) as Promise<React>,
    import(/* @vite-ignore */ DOM_URL) as Promise<ReactDom>,
    import(/* @vite-ignore */ CLIENT_URL) as Promise<ReactClient>
  ]);
  return {react, dom, client};
}

/** @sideEffect Registers the run's effect and root teardown. */
function createScope(): ViewScope & {readonly dispose: () => void} {
  const stops = new Set<() => void>();
  const state = {isDisposed: false};
  const dispose = () => {
    state.isDisposed = true;
    for (const stop of stops) {
      stop();
    }
    stops.clear();
  };
  disposers.add(dispose);
  return {
    effect: run => {
      if (state.isDisposed) {
        return () => undefined;
      }
      const stop = effect(run);
      stops.add(stop);
      return () => {
        stops.delete(stop);
        stop();
      };
    },
    addDisposer: stop => {
      if (state.isDisposed) {
        stop();
        return;
      }
      stops.add(stop);
    },
    dispose
  };
}

/** @sideEffect Attaches a real view container and registers its cleanup. */
function createRun(tag = 'div') {
  const element = document.createElement(tag);
  document.body.append(element);
  const scope = createScope();
  const face = createCellFace();
  const api = createReactModule({
    binding: {window, document, element, theme: signal<'light' | 'dark'>('light')},
    scope,
    face
  });
  disposers.add(() => element.remove());
  return {api, element, face, dispose: scope.dispose};
}
