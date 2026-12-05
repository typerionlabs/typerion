import type {ThemedToken} from '@shikijs/core';
import {CELL_LANGUAGES, LANGUAGE_NAMES as CELL_NAMES} from '@typerionlabs/format/languages';
import {escapeHtml} from '@typerionlabs/format/text-html';
import {useEffect, useRef, useState} from 'react';
import type {CSSProperties, ReactNode} from 'react';

import {trackCodeFocus} from '#/lib/codeFocus.ts';
import {createNearScreenObserver} from '#/lib/nearScreen.ts';
import type {ReadCodeLanguage} from '#/types/readCode.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type Highlight = {
  readonly source: string;
  readonly language: ReadCodeLanguage;
} & (
  | {readonly tokens: ThemedToken[][]; readonly error?: never}
  | {readonly error: unknown; readonly tokens?: never}
);

type TokenStyle = CSSProperties & {'--read-code-color': string | undefined};

type MarkStyle = CSSProperties & {'--marked-line': number};

/*
 * Constants.
 */

const LANGUAGE_NAMES = {
  ...(Object.fromEntries(
    CELL_LANGUAGES.map(language => [language, CELL_NAMES[language].sourceName])
  ) as Record<keyof typeof CELL_NAMES, string>),
  html: 'HTML',
  css: 'CSS'
};

/*
 * Components.
 */

/**
 * Plain source on the server and first paint, colored near the viewport without an editor. `markedLine`,
 * counted from 1, is a linked definition's line, tinted behind the code.
 * Its `data-highlight` reads `done` once its colors are set, so a page shot can wait for them.
 */
export function ReadCodeBlock({
  source,
  language,
  markedLine
}: {
  source: string;
  language: ReadCodeLanguage;
  markedLine?: number;
}) {
  const hostRef = useRef<HTMLPreElement>(null);
  const [highlight, setHighlight] = useState<Highlight>();
  const current = highlight?.source === source && highlight.language === language ? highlight : undefined;

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    const pending = new AbortController();
    const observer = createNearScreenObserver(host.ownerDocument, () => {
      void import('#/readCodeHighlight.ts')
        .then(module => module.highlightReadCode(source, language, pending.signal))
        .then(
          tokens => {
            if (!pending.signal.aborted && tokens !== undefined) {
              setHighlight({source, language, tokens});
            }
          },
          (error: unknown) => {
            if (!pending.signal.aborted) {
              setHighlight({source, language, error});
            }
          }
        );
    });
    observer.observe(host);
    return () => {
      pending.abort();
      observer.disconnect();
    };
  }, [source, language]);

  if (current !== undefined && 'error' in current) {
    throw current.error;
  }
  const code = renderSource(source, current?.tokens);
  return (
    <pre
      ref={element => {
        hostRef.current = element;
        return trackCodeFocus(element);
      }}
      className={surface}
      tabIndex={0}
      role="group"
      aria-label={computeLabel(language, markedLine)}
      data-marked={markedLine === undefined ? undefined : ''}
      data-highlight={current === undefined ? 'pending' : 'done'}
    >
      {markedLine === undefined ? code : <MarkedRun line={markedLine}>{code}</MarkedRun>}
    </pre>
  );
}

/** The code with a linked definition's line tinted behind it, as wide as the code's longest line. */
function MarkedRun({line, children}: {line: number; children: ReactNode}) {
  const style: MarkStyle = {'--marked-line': line};
  return (
    <span className={markedRun}>
      <span className={marked} data-marked-line={line} style={style} aria-hidden="true" />
      {children}
    </span>
  );
}

/*
 * Styles.
 */

const surface = css({
  position: 'relative',
  overflowX: 'auto',
  minWidth: 'none',
  margin: 'none',
  padding: 'code',
  backgroundColor: 'code.bg',
  color: 'code.text',
  fontFamily: 'code',
  fontSize: 'code',
  isolation: 'isolate',
  fontVariantLigatures: 'none',
  lineHeight: 'code',
  '& code': {position: 'relative', zIndex: 'lifted', font: 'inherit'},
  whiteSpace: 'pre',
  // A marked block's run holds its padding, so the tint spans the code's whole scrolled width.
  '&[data-marked]': {padding: 'none'},
  _focusVisible: {
    outlineWidth: 'focusRing',
    outlineStyle: 'solid',
    outlineColor: 'focusRing',
    outlineOffset: 'calc(-1 * {spacing.focusRing.offset})'
  }
});

const coloredToken = css({color: 'var(--read-code-color)'});

const markedRun = css({
  position: 'relative',
  display: 'block',
  width: 'contentMax',
  minWidth: 'fill',
  padding: 'code'
});

// Code never wraps here, so a line's place is its number of line heights below the padding.
const marked = css({
  position: 'absolute',
  insetInline: 'none',
  top: 'calc(token(spacing.code) + (var(--marked-line) - 1) * token(sizes.codeLine))',
  height: 'codeLine',
  backgroundColor: 'codeSelection',
  borderInlineStartWidth: 'tonedEdge',
  borderInlineStartStyle: 'solid',
  borderInlineStartColor: 'accent',
  pointerEvents: 'none'
});

/*
 * Helpers.
 */

function computeLabel(language: ReadCodeLanguage, markedLine: number | undefined): string {
  const label = `${LANGUAGE_NAMES[language]} source`;
  return markedLine === undefined ? label : `${label}, with the definition on line ${markedLine}`;
}

function renderSource(source: string, tokens: ThemedToken[][] | undefined): ReactNode {
  if (tokens !== undefined) {
    return <code>{renderTokens(source, tokens)}</code>;
  }
  if (!source.includes('\r')) {
    return <code>{source}</code>;
  }
  // Character references survive HTML parsing, which normalizes literal carriage returns.
  return <code dangerouslySetInnerHTML={{__html: escapeHtml(source).replaceAll('\r', '&#13;')}} />;
}

function renderTokens(source: string, lines: ThemedToken[][]): ReactNode {
  // Shiki omits line separators. Authored slices retain CRLF, final newlines and astral text.
  const rendered: ReactNode[] = [];
  let offset = 0;
  for (const line of lines) {
    for (const entry of line) {
      if (entry.content.length === 0) {
        continue;
      }
      if (entry.offset > offset) {
        rendered.push(source.slice(offset, entry.offset));
      }
      const end = entry.offset + entry.content.length;
      const style: TokenStyle = {'--read-code-color': entry.color};
      rendered.push(
        <span key={entry.offset} className={coloredToken} style={style}>
          {source.slice(entry.offset, end)}
        </span>
      );
      offset = end;
    }
  }
  if (offset < source.length) {
    rendered.push(source.slice(offset));
  }
  return rendered;
}
