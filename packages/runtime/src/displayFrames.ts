/*
 * A display frame draws one cell's figure on the sandbox origin, so markup and specs from notebook code
 * never enter the app's document. The host posts the figure in, and hears back only from that frame.
 */

import * as v from 'valibot';

import type {DisplayFailure, DisplayValue} from '#/schemas/displays.ts';
import {displayFailedMessageSchema, RUNTIME_CHANNEL} from '#/schemas/messages.ts';
import type {DisplayFrameMessage, FrameTheme} from '#/schemas/messages.ts';

/**
 * Posts the figure to the frame, which draws it in `theme`. A figure the frame already shows, in the
 * same theme, is left as it is, so a reader's hover or focus on it stays.
 * @sideEffect Posts to the frame's window, on the sandbox origin only.
 */
export function showDisplay(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  display: DisplayValue,
  theme: FrameTheme
): void {
  const message: DisplayFrameMessage = {channel: RUNTIME_CHANNEL, type: 'show-display', display, theme};
  frame.contentWindow?.postMessage(message, sandboxOrigin);
}

/**
 * Hears the frame say its figure drew nothing, and why. Cell code can post as the frame, so the failure
 * is a reason to offer a fresh frame or say so, never more.
 * @sideEffect Listens for the window's messages until the returned removal.
 */
export function listenForDisplayFailure(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  onFailure: (failure: DisplayFailure) => void
): () => void {
  const handleMessage = (event: MessageEvent): void => {
    const isFromFrame =
      event.isTrusted && event.origin === sandboxOrigin && event.source === frame.contentWindow;
    if (!isFromFrame) {
      return;
    }
    const parsed = v.safeParse(displayFailedMessageSchema, event.data);
    if (parsed.success) {
      onFailure(parsed.output.failure);
    }
  };
  window.addEventListener('message', handleMessage);
  return () => window.removeEventListener('message', handleMessage);
}
