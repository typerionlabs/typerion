/**
 * A press lost to another window never sends its release back to the control.
 * @sideEffect Listens for page loss until the returned disposer runs.
 */
export function watchPressLoss(release: (event: Event) => void): () => void {
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  return () => {
    window.removeEventListener('blur', release);
    document.removeEventListener('visibilitychange', release);
  };
}
