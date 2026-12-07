import {matchesKeyboardEvent} from '@tanstack/hotkeys';
import * as v from 'valibot';

import {FRAME_CHORDS} from '#/frameBindings.ts';
import type {FrameShortcut} from '#/frameShortcuts.ts';
import {readSettledHeight} from '#/sandbox/frameSize.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';

/*
 * Constants.
 */

const VIEW_NAMES: Readonly<Record<string, string>> = {canvas: 'Canvas', img: 'Image', svg: 'SVG view'};

/*
 * Schemas.
 */

const viewAddressMessageSchema = v.strictObject({
  channel: v.string(),
  type: v.literal('set-view-address'),
  name: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))
});

/*
 * Script.
 */

// The window outlives each shell. Its boot API installs listeners in the frame's own realm.
Object.defineProperty(globalThis, Symbol.for('typerion.view'), {
  value: Object.freeze({observeSize, forwardShortcuts: forwardFrameShortcuts})
});
// A frame keeps the name it was created with. One that stops being the destination before a view is
// drawn in it must still give that name up, or the runtime can't tell it from the destination.
window.addEventListener('message', renameFromParent);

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
 * Reports come from this realm, which is how the host verifies their source window. A frame with no
 * width yet has no settled height, so it reports none until the resize that brings the width.
 * @sideEffect Observes the current document's content height.
 */
function observeSize(appOrigin: string, channel: string): void {
  const addressSchema = v.strictObject({...viewAddressMessageSchema.entries, channel: v.literal(channel)});
  const reportSize = (): void => {
    const height = readSettledHeight(document);
    if (height !== undefined) {
      const width = window.innerWidth;
      parent.postMessage(
        {channel, type: 'view-size', width, height, accessibleName: readViewName()},
        appOrigin
      );
    }
  };
  window.addEventListener('message', event => {
    if (event.source !== parent || event.origin !== appOrigin) {
      return;
    }
    const parsed = v.safeParse(addressSchema, event.data);
    if (parsed.success) {
      window.name = parsed.output.name;
      reportSize();
    }
  });
  new ResizeObserver(reportSize).observe(document.documentElement);
}

/**
 * Only the frame's parent sends from `parent`, and it chose this frame's name when it made it, so the
 * message needs no other proof before a view is drawn here.
 * @sideEffect Renames this frame.
 */
function renameFromParent(event: MessageEvent): void {
  if (event.source !== parent) {
    return;
  }
  const parsed = v.safeParse(viewAddressMessageSchema, event.data);
  if (parsed.success) {
    window.name = parsed.output.name;
  }
}

function readViewName(): string {
  const view = document.querySelector('[data-view]') ?? document.body;
  const drawing = view.querySelector('canvas, svg, img') ?? view;
  return readNamedView(view, drawing).slice(0, MAX_TEXT_LENGTH);
}

function readNamedView(view: Element, drawing: Element): string {
  const name = readElementName(view) ?? readElementName(drawing) ?? readViewKind(drawing);
  return name.trim() === '' ? readViewKind(drawing) : name;
}

function readElementName(element: Element): string | undefined {
  return (
    element.getAttribute('aria-label') ??
    element.getAttribute('alt') ??
    element.querySelector('desc, title')?.textContent.trim()
  );
}

function readViewKind(element: Element): string {
  return VIEW_NAMES[element.localName] ?? 'View';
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
