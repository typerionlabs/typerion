import {Link, Wordmark} from '@typerionlabs/ui';
import type {ReactElement} from 'react';

import {brandLink} from '#/sidebarStyles.ts';

/** The reader can draw the brand before its host supplies a home address. */
export function SidebarBrand({home, lockup}: {home?: string; lockup?: ReactElement}) {
  const content = lockup ?? <Wordmark />;
  // A lockup of a site's own names the link with what it shows, so its tag is part of the name.
  const label = lockup === undefined ? 'Typerion' : undefined;
  return (
    <span className={brandLink}>
      {home === undefined ? (
        <span>{content}</span>
      ) : (
        <Link href={home} aria-label={label}>
          {content}
        </Link>
      )}
    </span>
  );
}
