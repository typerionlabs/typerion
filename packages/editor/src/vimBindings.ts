/*
 * Vim's keys for a cell's editor, loaded only once an author turns them on, so nobody else downloads
 * them. At a cell's last line `j` moves on to the next cell, an editor or a data grid, and at its first
 * line `k` moves back, as Vim moves between lines.
 */

import {Prec} from '@codemirror/state';
import type {Extension} from '@codemirror/state';
import {EditorView, ViewPlugin} from '@codemirror/view';
import {getCM, vim} from '@replit/codemirror-vim';
import type {InputStateInterface} from '@replit/codemirror-vim';

import {moveToNeighborCell} from '#/vimCells.ts';
import type {VimDirection} from '#/vimCells.ts';
import {hideModeBar, showModeBar} from '#/vimModeBar.ts';
import {token} from '#styled-system/tokens/index.js';

/*
 * Types.
 */

/** What Vim says as its mode changes: `visual`, with `linewise` for `V`. */
type ModeChange = {readonly mode: string; readonly subMode?: string};

/*
 * Constants.
 */

/**
 * Vim's command line, as `:` or `/` opens it, floats where the mode bar is, as do its messages. The
 * editor shows it only while a command is typed or a message shows, so it never adds a line to a cell.
 */
const commandLineTheme = EditorView.theme({
  '.cm-panels-bottom': {
    position: 'fixed',
    left: token('spacing.floating.center'),
    bottom: token('spacing.floating.edge'),
    transform: 'translateX(-50%)',
    zIndex: token('zIndex.statusBar.message'),
    backgroundColor: token('colors.surface'),
    border: `${token('borderWidths.control')} solid ${token('colors.border')}`,
    borderRadius: token('radii.popover'),
    boxShadow: token('shadows.popover'),
    width: `min(${token('sizes.vim.commandLine')}, calc(100vw - ${token('spacing.floating.window')}))`
  },
  '.cm-vim-panel': {
    padding: `${token('spacing.floating.block')} ${token('spacing.floating.edge')}`,
    fontFamily: token('fonts.code'),
    fontSize: token('fontSizes.code'),
    color: token('colors.text')
  },
  '.cm-vim-message': {color: `${token('colors.text.muted')} !important`},
  '.cm-panels-bottom:has(.cm-vim-message)': {
    width: token('sizes.contentMax'),
    maxWidth: `calc(100vw - ${token('spacing.floating.window')})`
  },
  '.cm-vim-panel input': {fontFamily: token('fonts.code'), color: token('colors.text')}
});

/**
 * Vim's block cursor only in the editor that has focus, as Vim draws one cursor. The plugin outlines it
 * in every other editor on the page. Its layer holds only cursors, so a selection still shows unfocused.
 */
const unfocusedCursorTheme = EditorView.theme({
  '&:not(.cm-focused) .cm-vimCursorLayer': {display: 'none'}
});

/**
 * Shows Vim's mode in the page's one mode bar while this editor has focus. The bar lives outside every
 * editor: a line under each cell would make every cell taller, one under the cell in use would move the
 * cells below it, and an editor that counted it as its own would hide tooltips near its edges.
 */
const modeBarPlugin = ViewPlugin.define(view => {
  const cm = getCM(view);
  const current = {mode: 'normal'};
  const show = (): void => showModeBar(view.dom, current.mode);
  const hide = (): void => hideModeBar(view.dom);
  const onModeChange = (change: ModeChange): void => {
    current.mode = describeMode(change);
    if (view.hasFocus) {
      show();
    }
  };
  const onFocusOut = (event: FocusEvent): void => {
    if (!view.dom.contains(event.relatedTarget as Node | null)) {
      hide();
    }
  };
  cm?.on('vim-mode-change', onModeChange);
  view.dom.addEventListener('focusin', show);
  view.dom.addEventListener('focusout', onFocusOut);
  if (view.hasFocus) {
    show();
  }
  return {
    destroy: () => {
      cm?.off('vim-mode-change', onModeChange);
      view.dom.removeEventListener('focusin', show);
      view.dom.removeEventListener('focusout', onFocusOut);
      if (view.hasFocus) {
        hide();
      }
    }
  };
});

/*
 * Helpers.
 */

/** Vim's keys, with `j` and `k` crossing to the cell beside this one at its first and last lines. */
export function computeVimBindings(): Extension {
  return [
    // Before Vim, which would otherwise take `j` and `k` and stop at the edge.
    Prec.high(
      EditorView.domEventHandlers({
        keydown: (event, view) => {
          if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
            return false;
          }
          if (event.key === 'j') {
            return moveAcross(view, 'next');
          }
          return event.key === 'k' && moveAcross(view, 'previous');
        }
      })
    ),
    Prec.high(vim()),
    modeBarPlugin,
    commandLineTheme,
    unfocusedCursorTheme
  ];
}

/**
 * Moves to the cell beside this one, keeping the column as Vim does, when the cursor is at the edge in
 * normal mode with nothing pending, such as a count or an operator. False otherwise, so Vim moves
 * within the cell.
 */
function moveAcross(view: EditorView, direction: VimDirection): boolean {
  if (!checkIsIdleInNormalMode(view)) {
    return false;
  }
  const {doc, selection} = view.state;
  const line = doc.lineAt(selection.main.head);
  const isAtEdge = direction === 'next' ? line.number === doc.lines : line.number === 1;
  if (!isAtEdge) {
    return false;
  }
  return moveToNeighborCell(view.contentDOM, direction, {
    unit: 'character',
    index: selection.main.head - line.from
  });
}

function checkIsIdleInNormalMode(view: EditorView): boolean {
  const state = getCM(view)?.state.vim;
  if (state === undefined || state === null || state.insertMode || state.visualMode) {
    return false;
  }
  return checkHasNoPendingInput(state.inputState);
}

/** Counts, partial keys, operators and register choices all keep the next motion inside Vim. */
function checkHasNoPendingInput(input: InputStateInterface | undefined): boolean {
  if (input === undefined) {
    return true;
  }
  return (
    (input.operator === null || input.operator === undefined) &&
    input.keyBuffer.length === 0 &&
    input.prefixRepeat.length === 0 &&
    input.motionRepeat.length === 0 &&
    (input.registerName === null || input.registerName === undefined)
  );
}

function describeMode(change: ModeChange): string {
  if (change.subMode === undefined) {
    return change.mode;
  }
  return `${change.mode} ${change.subMode === 'linewise' ? 'line' : 'block'}`;
}
