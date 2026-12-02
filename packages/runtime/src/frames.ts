/*
 * The hidden runtime frame, one view frame per view cell beside it on the same origin, which the runtime
 * reaches by name through the shared parent, and one display frame per figure, which the host posts
 * into.
 */

import * as v from 'valibot';

import {FRAME_CHORDS} from '#/frameBindings.ts';
import {consumeShortcutBudget} from '#/frameShortcuts.ts';
import type {FrameShortcut, ShortcutBudget} from '#/frameShortcuts.ts';
import {
  FRAME_THEMES,
  frameShortcutMessageSchema,
  PARENT_ORIGIN_PARAM,
  RUNTIME_FILES_PARAM,
  RUNTIME_CHANNEL,
  THEME_PARAM
} from '#/schemas/messages.ts';
import type {FrameTheme, RunCell} from '#/schemas/messages.ts';

/*
 * Types.
 */

export type FrameKind = 'runtime' | 'view' | 'display';

/** Where a runtime frame's Python and R files come from: their CDNs, or the shared runtime files origin. */
export type RuntimeFileSource = 'cdn' | 'shared';

/*
 * Constants.
 */

/**
 * Scripts on the frame's own origin and nothing else: no
 * navigating the app, opening windows or submitting forms.
 */
export const FRAME_SANDBOX = 'allow-scripts allow-same-origin';

const PAGE_PATH_BY_KIND: Readonly<Record<FrameKind, string>> = {
  runtime: '/runtime.html',
  view: '/view.html',
  display: '/display.html'
};

export const DISPLAY_PAGE_PATH = PAGE_PATH_BY_KIND.display;

export const RUNTIME_PAGE_PATH = PAGE_PATH_BY_KIND.runtime;

/**
 * The shared runtime files origin's page, which is built apart from the sandbox pages, so it never
 * ships on a notebook's origin.
 */
export const RUNTIME_FILES_PAGE_PATH = '/runtime-files.html';

/** The runtime and display pages take server-provided configuration for their app messages. */
export const MESSAGED_PAGE_PATHS: readonly string[] = [RUNTIME_PAGE_PATH, DISPLAY_PAGE_PATH];

const VIEW_FRAME_NAME_PREFIX = 'typerion-view-';

/*
 * Helpers.
 */

/** A defined shell owns a view frame, even when its markup is empty or the frame is detached. */
export function checkOwnsViewFrame(cell: RunCell): boolean {
  return 'viewShell' in cell && cell.viewShell !== undefined;
}

export function computeFrameUrl(
  kind: FrameKind,
  sandboxOrigin: string,
  options: {
    readonly appOrigin: string;
    readonly theme: FrameTheme;
    readonly runtimeFiles?: RuntimeFileSource;
  }
): string {
  const url = new URL(PAGE_PATH_BY_KIND[kind], sandboxOrigin);
  url.searchParams.set(PARENT_ORIGIN_PARAM, options.appOrigin);
  url.searchParams.set(THEME_PARAM, options.theme);
  if (options.runtimeFiles === 'shared') {
    url.searchParams.set(RUNTIME_FILES_PARAM, options.runtimeFiles);
  }
  return url.href;
}

export function computeViewFrameName(cellName: string): string {
  return `${VIEW_FRAME_NAME_PREFIX}${cellName}`;
}

/**
 * A browsing context retains its name after its iframe's attribute changes.
 * @sideEffect Asks the view's own realm to update its runtime address.
 */
export function addressViewFrame(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  cellName: string | undefined
): void {
  frame.contentWindow?.postMessage(
    {
      channel: RUNTIME_CHANNEL,
      type: 'set-view-address',
      name: cellName === undefined ? '' : computeViewFrameName(cellName)
    },
    sandboxOrigin
  );
}

export function readRuntimeFileSource(pageUrl: string): RuntimeFileSource {
  return new URL(pageUrl).searchParams.get(RUNTIME_FILES_PARAM) === 'shared' ? 'shared' : 'cdn';
}

export function readFrameTheme(pageUrl: string): FrameTheme | undefined {
  const named = new URL(pageUrl).searchParams.get(THEME_PARAM);
  return FRAME_THEMES.find(theme => theme === named);
}

/**
 * Authored code can forge these requests. Only sidebar, mode and Run all are allowed, never data,
 * settings or navigation commands. Current focus and a per-frame budget bound that capability.
 * @sideEffect Listens until removal, dispatching complete chords to the existing app handlers.
 */
export function listenForFrameShortcuts(frame: HTMLIFrameElement, sandboxOrigin: string): () => void {
  const budget: ShortcutBudget = {startedAt: undefined, count: 0};
  const handleMessage = (event: MessageEvent): void => {
    const shortcut = readFrameShortcutRequest(event, frame, sandboxOrigin);
    if (shortcut === undefined) {
      return;
    }
    if (!consumeShortcutBudget(budget, performance.now())) {
      return;
    }
    dispatchFrameShortcut(frame.ownerDocument, shortcut);
  };
  window.addEventListener('message', handleMessage);
  return () => window.removeEventListener('message', handleMessage);
}

export function checkIsFrameMessage(
  event: MessageEvent,
  frame: HTMLIFrameElement,
  sandboxOrigin: string
): boolean {
  return event.isTrusted && event.origin === sandboxOrigin && event.source === frame.contentWindow;
}

function checkIsFocusedFrame(frame: HTMLIFrameElement): boolean {
  return frame.isConnected && frame.ownerDocument.activeElement === frame;
}

function readFrameShortcutRequest(
  event: MessageEvent,
  frame: HTMLIFrameElement,
  sandboxOrigin: string
): FrameShortcut | undefined {
  if (!checkIsFocusedFrame(frame) || !checkIsFrameMessage(event, frame, sandboxOrigin)) {
    return undefined;
  }
  const parsed = v.safeParse(frameShortcutMessageSchema, event.data);
  return parsed.success ? parsed.output.shortcut : undefined;
}

/**
 * A complete chord leaves no held keys behind when its action retires the sending frame.
 * @sideEffect Dispatches keyboard events.
 */
function dispatchFrameShortcut(document: Document, shortcut: FrameShortcut): void {
  const chord = readFrameChord(shortcut);
  const options: KeyboardEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    key: chord.key,
    ctrlKey: chord.ctrl,
    metaKey: chord.meta,
    shiftKey: chord.shift,
    altKey: chord.alt
  };
  document.dispatchEvent(new KeyboardEvent('keydown', options));
  document.dispatchEvent(new KeyboardEvent('keyup', options));
}

function readFrameChord(shortcut: FrameShortcut) {
  for (const binding of FRAME_CHORDS) {
    if (binding.shortcut === shortcut) {
      return binding.chord;
    }
  }
  throw new Error('A frame shortcut has no app chord.');
}
