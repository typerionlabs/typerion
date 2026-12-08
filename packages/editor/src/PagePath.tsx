import {Link} from '@typerionlabs/ui';

import {css} from '#styled-system/css/index.js';

/*
 * Components.
 */

/** A page's title and optional parent, sharing the room left by its bar's controls. */
export function PagePath({
  href,
  label,
  title
}: {title: string} & ({href: string; label: string} | {href?: never; label?: never})) {
  return (
    <p className={path}>
      {href !== undefined && (
        <span className={parentPart}>
          <Link href={href} placement="standalone">
            <span>{label}</span>
          </Link>
        </span>
      )}
      <span className={titlePart} aria-hidden="true">
        {href !== undefined && <span className={separator}>/</span>}
        <span className={titleText} title={title}>
          {title}
        </span>
      </span>
    </p>
  );
}

/*
 * Styles.
 */

const path = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'control.gap',
  flex: '1 1 auto',
  minWidth: 'none',
  margin: 'none',
  fontFamily: 'body',
  fontSize: 'pageTitle',
  whiteSpace: 'nowrap'
});

/** The parent, quieter than the title it leads to, which gives way only once the title has. */
const parentPart = css({
  display: 'flex',
  flex: '0 1 auto',
  minWidth: 'none',
  '& > a': {
    display: 'flex',
    alignItems: 'center',
    minWidth: 'none',
    fontWeight: 'control',
    color: 'text.muted',
    _visited: {color: 'text.muted'},
    _hover: {color: 'text'},
    // The link's own reach on a touch screen, which the shrinking above would otherwise undo.
    _pointerCoarse: {minWidth: 'touchTarget'}
  },
  '& > a > span': {minWidth: 'none', overflow: 'hidden', textOverflow: 'ellipsis'}
});

const titlePart = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'control.gap',
  // Shrinking shares a shortfall by weight, so this one leaves the parent whole while the title has
  // room to give.
  flex: '0 1000 auto',
  minWidth: 'titleMin'
});

const separator = css({flex: 'none', color: 'text.muted'});

const titleText = css({
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  fontWeight: 'pageTitle',
  color: 'text'
});
