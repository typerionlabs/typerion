import type {Ref} from 'react';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const MEDIA_VIEWPORT_EDGE = 1;

/*
 * Components.
 */

/** Keeps the runtime rendered so Chromium delivers media-query change events. */
export function RuntimeFrame({ref}: {ref: Ref<HTMLIFrameElement>}) {
  return (
    <iframe
      ref={ref}
      title="Notebook runtime"
      width={MEDIA_VIEWPORT_EDGE}
      height={MEDIA_VIEWPORT_EDGE}
      aria-hidden="true"
      tabIndex={-1}
      className={runtimeFrame}
    />
  );
}

/*
 * Styles.
 */

const runtimeFrame = css({
  position: 'fixed',
  inset: 'none',
  opacity: 'hidden',
  pointerEvents: 'none',
  border: 'none'
});
