/*
 * The hidden runtime frame, one view frame per view cell beside it on the same origin, which the runtime
 * reaches by name through the shared parent, and one display frame per figure, which the host posts
 * into.
 */

import {FRAME_THEMES, PARENT_ORIGIN_PARAM, THEME_PARAM} from '#/schemas/messages.ts';
import type {FrameTheme, RunCell} from '#/schemas/messages.ts';

/*
 * Types.
 */

export type FrameKind = 'runtime' | 'view' | 'display';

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

/** The pages that take messages from the app, and so check whom they take them from. */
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
  options: {readonly appOrigin: string; readonly theme: FrameTheme}
): string {
  const url = new URL(PAGE_PATH_BY_KIND[kind], sandboxOrigin);
  url.searchParams.set(PARENT_ORIGIN_PARAM, options.appOrigin);
  url.searchParams.set(THEME_PARAM, options.theme);
  return url.href;
}

export function computeViewFrameName(cellName: string): string {
  return `${VIEW_FRAME_NAME_PREFIX}${cellName}`;
}

export function readFrameTheme(pageUrl: string): FrameTheme | undefined {
  const named = new URL(pageUrl).searchParams.get(THEME_PARAM);
  return FRAME_THEMES.find(theme => theme === named);
}
