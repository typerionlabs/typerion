/**
 * The router's `scrollRestoration`, one per router. The router treats its first render like a navigation
 * and scrolls to the top. On a slow link a visitor may already be scrolling the server-rendered page by
 * then, so the first render keeps their place. Later navigations restore or reset scroll as usual.
 * A host's router file imports this module on every first load, so it imports nothing.
 */
export function createScrollRestoration(): () => boolean {
  const state = {hasRendered: false};
  return () => {
    const isFirstRender = !state.hasRendered;
    state.hasRendered = true;
    return !isFirstRender;
  };
}
