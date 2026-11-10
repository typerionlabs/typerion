import {matchesKeyboardEvent} from '@tanstack/hotkeys';

import {FRAME_CHORDS} from '#/frameBindings.ts';
import type {FrameShortcut} from '#/frameShortcuts.ts';

/*
 * Script.
 */

// The window outlives each shell. Its boot API installs listeners in the frame's own realm.
Object.defineProperty(globalThis, Symbol.for('typerion.view'), {
  value: Object.freeze({observeSize, forwardShortcuts: forwardFrameShortcuts})
});

/*
 * Helpers.
 */

/** @sideEffect Relays the frame's app chords until its document is replaced or retired. */
export function forwardFrameShortcuts(appOrigin: string, channel: string): void {
  const forward = (event: KeyboardEvent): void => {
    if (!checkCanForward(event)) {
      return;
    }
    const shortcut = computeShortcut(event);
    if (shortcut === undefined) {
      return;
    }
    event.preventDefault();
    parent.postMessage({channel, type: 'frame-shortcut', shortcut}, appOrigin);
  };
  // A widget may install window handlers after boot. Keep cancellation synchronous, after theirs.
  window.addEventListener(
    'keydown',
    () => {
      window.removeEventListener('keydown', forward);
      window.addEventListener('keydown', forward);
    },
    {capture: true}
  );
}

/**
 * Reports come from this realm, which is how the host verifies their source window.
 * @sideEffect Observes the current document's content height.
 */
function observeSize(appOrigin: string, channel: string): void {
  new ResizeObserver(() => {
    const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    parent.postMessage({channel, type: 'view-size', height}, appOrigin);
  }).observe(document.documentElement);
}

function checkCanForward(event: KeyboardEvent): boolean {
  return event.isTrusted && !event.defaultPrevented && !event.cancelBubble;
}

function computeShortcut(event: KeyboardEvent): FrameShortcut | undefined {
  for (const binding of FRAME_CHORDS) {
    if (matchesKeyboardEvent(event, binding.chord)) {
      return binding.shortcut;
    }
  }
  return undefined;
}
