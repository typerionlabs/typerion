import {escapeHtml} from '@typerionlabs/format/text-html';
import {prepareTextTemplate} from '@typerionlabs/format/text-preparation';
import type {MathDrawing, PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import {checkGlyph, Icon} from '@typerionlabs/ui';
import {link} from '@typerionlabs/ui/recipes';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

import {EDITING_LANGUAGES} from '#/editingLanguages.ts';
import {parseIsSafeTextUrl, normalizeTextUrl} from '#/textUrls.ts';
import type {ReadCodeLanguage} from '#/types/readCode.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const PROSE_LINK_CLASS = link({variant: 'prose'});
const TASK_CHECKBOX_MARK_CLASS = css({
  width: 'checkbox.mark',
  height: 'checkbox.mark',
  color: 'onAccent',
  _highContrast: {color: 'surface'}
});
const TASK_CHECKBOX_MARK = renderToStaticMarkup(
  createElement(
    'span',
    {className: 'task-list-box', 'aria-hidden': true},
    createElement(Icon, {glyph: checkGlyph, className: `${TASK_CHECKBOX_MARK_CLASS} task-list-mark`})
  )
);
const CODE_LANGUAGES = Object.fromEntries(
  Object.entries(EDITING_LANGUAGES).flatMap(([language, {highlight}]) =>
    highlight === undefined ? [] : highlight.fenceTags.map(tag => [tag, language])
  )
) as Readonly<Record<string, ReadCodeLanguage>>;

/*
 * Helpers.
 */

/**
 * Adds the design system and code highlighting to shared prose preparation.
 * @sideEffect Loads the code highlighter when needed.
 */
export function renderTextTemplate(
  source: string,
  lastFormulas: readonly (MathDrawing | null)[] = []
): Promise<PreparedTextTemplate> {
  return prepareTextTemplate(source, {
    lastFormulas,
    linkClass: PROSE_LINK_CLASS,
    taskCheckboxMark: TASK_CHECKBOX_MARK,
    renderCodeExample,
    validateLink: parseIsSafeTextUrl,
    normalizeLink: normalizeTextUrl
  });
}

/**
 * Colors literal examples at preparation, so a published reader needs no highlighting engine.
 * @sideEffect Loads the highlighter and its grammar cache.
 */
async function renderCodeExample(source: string, languageName: string): Promise<string | undefined> {
  const normalizedLanguage = languageName.toLowerCase();
  const language = Object.hasOwn(CODE_LANGUAGES, normalizedLanguage)
    ? CODE_LANGUAGES[normalizedLanguage]
    : undefined;
  if (language === undefined) {
    return undefined;
  }
  // Plain prose must not load the highlighting engine or any of its grammars.
  const {highlightReadCode} = await import('#/readCodeHighlight.ts');
  const lines = await highlightReadCode(source, language, new AbortController().signal);
  const tokens = (lines ?? []).flat().filter(token => token.content.length > 0);
  const colored = tokens
    .map((token, index) => {
      const previous = tokens[index - 1];
      const from = previous === undefined ? 0 : previous.offset + previous.content.length;
      const gap = escapeHtml(source.slice(from, token.offset));
      const content = escapeHtml(token.content);
      return `${gap}<span style="color:${escapeHtml(token.color ?? 'inherit')}">${content}</span>`;
    })
    .join('');
  const last = tokens.at(-1);
  const tail = escapeHtml(source.slice(last === undefined ? 0 : last.offset + last.content.length));
  return `<pre><code class="language-${escapeHtml(languageName)}">${colored}${tail}</code></pre>\n`;
}
