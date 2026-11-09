/*
 * Vim's one register for the page, as the editors' Vim keeps it, so a data grid yanks into it and pastes
 * from it too. Loaded only with Vim's keys on, beside the editors' own Vim. It lives as long as the page,
 * apart from the system clipboard.
 */

import {Vim} from '@replit/codemirror-vim';

/*
 * Types.
 */

/** What the register holds: text, and whether it is whole lines, as `yy` yanks. */
export type VimRegisterText = {readonly text: string; readonly isLinewise: boolean};

const LINEWISE = true;

/*
 * Helpers.
 */

/**
 * Puts whole lines in the register, as Vim's own `yy` or `dd` does, so the numbered registers follow.
 * @sideEffect Writes Vim's register.
 */
export function writeVimLines(text: string, operator: 'yank' | 'delete'): void {
  Vim.getRegisterController().pushText(undefined, operator, text, LINEWISE);
}

/** What `p` would paste, or `undefined` while nothing has been yanked. */
export function readVimRegister(): VimRegisterText | undefined {
  const register = Vim.getRegisterController().getRegister();
  const text = register.toString();
  return text === '' ? undefined : {text, isLinewise: register.linewise === true};
}
