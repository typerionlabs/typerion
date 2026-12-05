import type {CellLanguage} from '@typerionlabs/format';
import {LANGUAGE_NAMES} from '@typerionlabs/format/languages';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** The same language name and badge in author headings and visible reader source. */
export function CellLanguageLabel({language}: {readonly language: CellLanguage}) {
  const names = LANGUAGE_NAMES[language];
  return (
    <abbr className={languageBadge} title={names.full} aria-label={names.full}>
      <span className={centeredCaps}>{names.short}</span>
    </abbr>
  );
}

/*
 * Styles.
 */

const languageBadge = css({
  flex: 'none',
  boxSizing: 'content-box',
  width: 'badge',
  paddingBlock: 'badge.block',
  paddingInline: 'badge.inline',
  marginRight: '-cell.badgeOverlap',
  borderRadius: 'badge',
  backgroundColor: 'code.bg',
  fontFamily: 'code',
  fontSize: 'badge',
  fontWeight: 'badge',
  lineHeight: 'badge',
  // A fixed line slot keeps the badge's size independent of its font's trimmed cap height.
  '@supports (text-box: trim-both cap alphabetic)': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    height: 'cellHeaderLine'
  },
  textAlign: 'center',
  color: 'text.muted',
  // An `abbr` is underlined by default, and its tooltip already explains it.
  textDecoration: 'none',
  cursor: 'default',
  userSelect: 'none'
});

const centeredCaps = css({
  display: 'block',
  '@supports (text-box: trim-both cap alphabetic)': {textBox: 'trim-both cap alphabetic'}
});
