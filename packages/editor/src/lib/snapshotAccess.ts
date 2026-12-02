/**
 * Self-contained so inline painters share the same revocation lifecycle.
 * @sideEffect Listens to storage and page restoration.
 */
export function watchSnapshotAccess(root: HTMLElement, check: () => boolean, clear: () => void): void {
  const refresh = () => {
    if (!root.isConnected) {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
      return;
    }
    if (!check()) {
      clear();
    }
  };
  window.addEventListener('storage', refresh);
  window.addEventListener('pageshow', refresh);
}
