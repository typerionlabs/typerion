import {checkGlyph, Icon} from '@typerionlabs/ui';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

export function HistoryMarkerContents({label}: {readonly label: string}) {
  return (
    <span className={contents} aria-label={label}>
      <Icon glyph={checkGlyph} size="xs" />
      <span className={text}>{label}</span>
    </span>
  );
}

/*
 * Styles.
 */

const contents = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'control.gap',
  minWidth: 'none',
  maxWidth: 'fill',
  verticalAlign: 'middle',
  '& > svg': {flexShrink: '0'}
});
const text = css({minWidth: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'});
