import {describeMissingHtmlView} from '@typerionlabs/format/cells';

import type {CellFace} from '#/sandbox/cellFace.ts';
import {RUNTIME_BRIDGE_KEY} from '#/sandbox/cellModules.ts';
import {untrack} from '#/sandbox/signals.ts';
import type {Signal} from '#/sandbox/signals.ts';
import type {ViewBinding, ViewScope} from '#/sandbox/viewApi.ts';

/*
 * Types.
 */

/** The lock-pinned hooks and DOM root factory the bridge consumes. */
export type ReactBindings = {
  readonly useSyncExternalStore: <T>(subscribe: (notify: () => void) => () => void, snapshot: () => T) => T;
  readonly createRoot: (element: HTMLElement) => {
    readonly render: (node: unknown) => void;
    readonly unmount: () => void;
  };
};

/*
 * Constants.
 */

export const REACT_MODULE_SPECIFIER = 'typerion:react';

/*
 * Helpers.
 */

/** @sideEffect Registers the React root with the run's existing view scope. */
export function createReactModule(parts: {
  readonly binding: ViewBinding | undefined;
  readonly scope: ViewScope;
  readonly face: CellFace;
}) {
  const state: {root: ReturnType<ReactBindings['createRoot']> | undefined; isDisposed: boolean} = {
    root: undefined,
    isDisposed: false
  };
  parts.scope.addDisposer(() => {
    state.isDisposed = true;
    const root = state.root;
    state.root = undefined;
    root?.unmount();
  });
  return {
    useSignal: <T>(source: Signal<T>, useSyncExternalStore: ReactBindings['useSyncExternalStore']): T => {
      if (state.isDisposed) {
        throw new Error(
          "This cell's React run ended. A retired useSignal can't subscribe another run's component."
        );
      }
      return useSyncExternalStore(
        notify =>
          parts.scope.effect(() => {
            source.get();
            untrack(notify);
          }),
        () => untrack(() => source.get())
      );
    },
    mount: (node: unknown, createRoot: ReactBindings['createRoot']): void => {
      if (state.isDisposed) {
        throw new Error("This cell's React run ended. A retired mount can't draw into another run's view.");
      }
      if (state.root === undefined) {
        const element = parts.binding?.element;
        if (element === undefined) {
          throw new Error(describeMissingHtmlView('mount'));
        }
        if (element.localName === 'canvas') {
          throw new Error('mount() needs a container such as <div data-view>, not a canvas drawing surface.');
        }
        parts.face.claim('React view', undefined);
        state.root = createRoot(element);
      }
      state.root.render(node);
    }
  };
}

/**
 * Both bindings import the exact modules the notebook's lock resolved for authored imports and JSX.
 * The bridge captures this run before any author code can retain its functions.
 * @throws When the build did not resolve React's required package modules.
 */
export function computeReactModuleSource(
  cellName: string,
  runKey: number,
  moduleUrlByPackage: ReadonlyMap<string, string>
): string {
  const react = requirePackageUrl('react', moduleUrlByPackage);
  const client = requirePackageUrl('react-dom/client', moduleUrlByPackage);
  const read = `globalThis[Symbol.for(${JSON.stringify(RUNTIME_BRIDGE_KEY.description)})].readModule(${JSON.stringify(cellName)}, ${runKey}, ${JSON.stringify(REACT_MODULE_SPECIFIER)})`;
  return `import {useSyncExternalStore} from ${JSON.stringify(react)};
import {createRoot} from ${JSON.stringify(client)};
const api = ${read};
export function useSignal(source) { return api.useSignal(source, useSyncExternalStore); }
export function mount(node) { return api.mount(node, createRoot); }
`;
}

function requirePackageUrl(specifier: string, moduleUrlByPackage: ReadonlyMap<string, string>): string {
  const url = moduleUrlByPackage.get(specifier);
  if (url === undefined) {
    throw new Error(
      `\`${specifier}\` has no pinned module for typerion:react in this run. Check the notebook again once it can reach esm.sh.`
    );
  }
  return url;
}
