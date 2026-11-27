import {Link, Wordmark} from '@typerionlabs/ui';

import {brandLink} from '#/sidebarStyles.ts';

/** The reader can draw the brand before its host supplies a home address. */
export function SidebarBrand({home}: {home?: string}) {
  const content = <Wordmark />;
  return (
    <span className={brandLink}>
      {home === undefined ? (
        <span>{content}</span>
      ) : (
        <Link href={home} aria-label="Typerion">
          {content}
        </Link>
      )}
    </span>
  );
}
