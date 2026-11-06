// The page's theme from the first paint, before the runtime writes the cell's shell here. A frame whose
// color scheme differs from the page's gets an opaque backdrop from the browser.
const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') {
  document.documentElement.style.colorScheme = theme;
}

// The window outlives each shell the runtime writes, so the runtime asks it to watch each new one. The
// observer is this realm's, so its reports come from this frame, which is how the app tells them from
// any other frame's. The root element's box shrinks with the content, unlike `scrollHeight`.
Object.defineProperty(globalThis, Symbol.for('typerion.view'), {
  value: Object.freeze({
    observeSize: (appOrigin, channel) => {
      new ResizeObserver(() => {
        const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
        parent.postMessage({channel, type: 'view-size', height}, appOrigin);
      }).observe(document.documentElement);
    }
  })
});
