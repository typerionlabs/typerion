import type {ReactNode} from 'react';

import {INLINE_CODE_CLASS} from '#/inlineCode.ts';

/** Code in a line of text, such as a name the author types exactly. */
export function InlineCode({children}: {children: ReactNode}) {
  return <code className={INLINE_CODE_CLASS}>{children}</code>;
}
