import {BrandMark, Link} from '@typerionlabs/ui';

import {brandLink} from '#/sidebarStyles.ts';

/*
 * Constants.
 */

const BRAND_MARK_SIZE = 22;

/*
 * Components.
 */

/** The reader can draw the brand before its host supplies a home address. */
export function SidebarBrand({home}: {home?: string}) {
  const content = (
    <>
      <BrandMark size={BRAND_MARK_SIZE} />
      <span>Typerion</span>
    </>
  );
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
