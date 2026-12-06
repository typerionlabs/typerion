/*
 * Editors show Vim's mode inside their own status line. Data grids share the page's floating bar.
 * Only the last focused owner may hide its mode, so moving focus cannot hide the next owner's.
 */

import {VIM_MODE_BAR_ATTRIBUTE} from '#/keyBindings.ts';
import {gridMessage, modeBar} from '#/vimModeBar.styles.ts';

/*
 * Constants.
 */

/** Whichever showed the bar last, the only one that may hide it. */
const shown: {owner: Element | undefined} = {owner: undefined};

/** How long a message shows, as long as the editors' Vim shows "lines yanked". */
const MESSAGE_MS = 1500;

/** Marks the page's one element for a grid's Vim messages. */
const MESSAGE_ATTRIBUTE = 'data-vim-message';

/** The timer that hides the message shown last. */
const message: {timer: number | undefined} = {timer: undefined};

/*
 * Helpers.
 */

/** @sideEffect Shows `mode`, such as `normal` or `visual line`, in the bar, for `owner`. */
export function showModeBar(owner: Element, mode: string): void {
  if (shown.owner !== undefined && shown.owner !== owner) {
    readOwnerModeBar(shown.owner).hidden = true;
  }
  const bar = readOwnerModeBar(owner);
  bar.textContent = `--${mode.toUpperCase()}--`;
  bar.hidden = false;
  shown.owner = owner;
}

/** @sideEffect Hides the bar, when `owner` showed it last. */
export function hideModeBar(owner: Element): void {
  if (shown.owner !== owner) {
    return;
  }
  readOwnerModeBar(owner).hidden = true;
  shown.owner = undefined;
}

function readOwnerModeBar(owner: Element): HTMLElement {
  return (
    owner.closest('[data-cell-editor]')?.querySelector<HTMLElement>('[data-editor-vim-mode]') ??
    readModeBar(owner.ownerDocument)
  );
}

/**
 * Shows `text` where an editor's Vim shows its messages, over the mode bar, for a moment. Hidden from
 * screen readers, as the editors' are.
 * @sideEffect Writes the page's message element and starts a timer.
 */
export function showVimMessage(document: Document, text: string): void {
  const element = readMessage(document);
  element.textContent = text;
  element.hidden = false;
  window.clearTimeout(message.timer);
  message.timer = window.setTimeout(() => {
    element.hidden = true;
  }, MESSAGE_MS);
}

function readMessage(document: Document): HTMLElement {
  const existing = document.querySelector<HTMLElement>(`[${MESSAGE_ATTRIBUTE}]`);
  if (existing !== null) {
    return existing;
  }
  const element = document.createElement('div');
  element.setAttribute(MESSAGE_ATTRIBUTE, '');
  element.setAttribute('aria-hidden', 'true');
  element.className = gridMessage;
  element.hidden = true;
  document.body.append(element);
  return element;
}

/** The page's one mode bar, made on first use. Hidden from screen readers, which hear the focus itself. */
function readModeBar(document: Document): HTMLElement {
  const existing = document.querySelector<HTMLElement>(`[${VIM_MODE_BAR_ATTRIBUTE}]`);
  if (existing !== null) {
    return existing;
  }
  const bar = document.createElement('div');
  bar.setAttribute(VIM_MODE_BAR_ATTRIBUTE, '');
  bar.setAttribute('aria-hidden', 'true');
  bar.className = modeBar;
  bar.hidden = true;
  document.body.append(bar);
  return bar;
}
