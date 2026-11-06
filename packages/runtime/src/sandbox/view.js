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
