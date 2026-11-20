import {Button, checkGlyph, copyGlyph, Icon} from '@typerionlabs/ui';

import {useClipboardCopy} from '#/lib/clipboardCopy.ts';
import {COPY_PROMPT_LABEL, PROMPT_COPIED, writeOtherNotebookNote} from '#/otherNotebook.ts';
import type {OtherNotebook} from '#/otherNotebook.ts';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Components.
 */

/**
 * What an opened file that is another tool's notebook is, and the prompt that asks the author's agent to
 * convert it, by the guide on the app the author is using.
 */
export function OtherNotebookNote({
  other,
  writePrompt
}: {
  other: OtherNotebook;
  writePrompt: (other: OtherNotebook, origin: string) => string;
}) {
  const prompt = writePrompt(other, window.location.origin);
  const {isCopied, copy} = useClipboardCopy(prompt);
  return (
    <div className={note} role="group" aria-label={`Convert ${other.fileName}`}>
      <p className={measure}>{writeOtherNotebookNote(other)}</p>
      <p className={cx(measure, promptBlock)}>{prompt}</p>
      <Button size="sm" onPress={copy}>
        <Icon glyph={isCopied ? checkGlyph : copyGlyph} />
        {COPY_PROMPT_LABEL}
      </Button>
      <span className={css({srOnly: true})} role="status">
        {isCopied ? PROMPT_COPIED : ''}
      </span>
    </div>
  );
}

/*
 * Styles.
 */

/**
 * Under the open row, on a line of its own as its problem is. Its width is the row's whole width, so a
 * wrapping row gives it a line and a stacked row can't grow past the screen to fit its text.
 */
const note = css({
  flexBasis: 'fill',
  width: 'fill',
  minWidth: 'none',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 'openRow.row',
  fontSize: 'note'
});

/**
 * The lede's measure, on the text itself, since a capped width on the note would let it share a line. A
 * long address breaks anywhere, so on a phone the prompt fits the screen rather than its longest word.
 */
const measure = css({maxWidth: 'lede', overflowWrap: 'anywhere'});

/** The prompt, set apart as the text the author copies. */
const promptBlock = css({
  padding: 'control.inline',
  borderRadius: 'row',
  color: 'code.text',
  backgroundColor: 'code.bg'
});
