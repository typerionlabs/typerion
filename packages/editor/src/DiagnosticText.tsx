import {INLINE_CODE_CLASS} from '@typerionlabs/ui/inline-code';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const messageStyle = css({
  fontFamily: 'body',
  fontSize: 'log',
  lineHeight: 'body',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere'
});

/*
 * Components.
 */

/** Diagnostic prose with backticked instructions set as code, never interpreted as markup. */
export function DiagnosticText({message}: {readonly message: string}) {
  return (
    <span className={messageStyle}>
      {splitMessage(message).map((part, index) =>
        part.isCode ? (
          <code key={index} className={INLINE_CODE_CLASS}>
            {part.text}
          </code>
        ) : (
          part.text
        )
      )}
    </span>
  );
}

/*
 * Helpers.
 */

/** @sideEffect Creates the same diagnostic text for CodeMirror's DOM-owned tooltip. */
export function createDiagnosticText(message: string): HTMLElement {
  const element = document.createElement('span');
  element.className = messageStyle;
  for (const part of splitMessage(message)) {
    if (part.isCode) {
      const code = document.createElement('code');
      code.className = INLINE_CODE_CLASS;
      code.textContent = part.text;
      element.append(code);
    } else {
      element.append(part.text);
    }
  }
  return element;
}

function splitMessage(message: string) {
  return message.split(/(`[^`\n]+`)/g).map(part => {
    const isCode = part.startsWith('`') && part.endsWith('`') && part.length > 2;
    return {isCode, text: isCode ? part.slice(1, -1) : part};
  });
}
