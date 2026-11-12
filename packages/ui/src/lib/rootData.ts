import {useSyncExternalStore} from 'react';

/**
 * Reads a `data-*` attribute on the page's root by its `dataset` key, such as `sidebar` for
 * `data-sidebar`, and re-renders as it changes.
 * The page's shell sets these before any component can, so the root is where layout state outside
 * React lives.
 * @sideEffect Watches the root's attribute while a component reads it.
 */
export function useRootData(name: string): string | undefined {
  return useSyncExternalStore(
    onChange => {
      const observer = new MutationObserver(onChange);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: [computeAttribute(name)]
      });
      return () => observer.disconnect();
    },
    () => document.documentElement.dataset[name],
    readServerData
  );
}

/*
 * Helpers.
 */

/** The attribute a `dataset` key names: `sidebarDrawer` is `data-sidebar-drawer`. */
function computeAttribute(name: string): string {
  return `data-${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`;
}

function readServerData(): undefined {
  return undefined;
}
