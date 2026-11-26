import {createFileRoute} from '@tanstack/react-router';
import {OpenNotebookFile, PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {BrandMark} from '@typerionlabs/ui';

import {SITE_DESCRIPTION} from '#/lib/siteDescription.ts';

/*
 * Constants.
 */

const TITLE_MARK_SIZE = 44;

/*
 * Components.
 */

export const Route = createFileRoute('/_shell/')({
  component: Home
});

function Home() {
  const {host} = Route.useRouteContext();
  return (
    <PageFrame
      title="Typerion"
      barTitle="hidden"
      heading={
        <>
          <PageHeading
            title="Typerion"
            lede={`${SITE_DESCRIPTION} Your local drafts stay in this browser’s storage.`}
            ledeWidth="full"
            layout="listing"
            mark={<BrandMark size={TITLE_MARK_SIZE} />}
          />
          <OpenNotebookFile host={host} />
        </>
      }
    >
      {host.slots?.frontPage}
    </PageFrame>
  );
}
