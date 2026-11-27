import {createFileRoute} from '@tanstack/react-router';
import {OpenNotebookFile, PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {Wordmark} from '@typerionlabs/ui';

import {SITE_DESCRIPTION} from '#/lib/siteDescription.ts';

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
            title={<Wordmark size="title" />}
            lede={`${SITE_DESCRIPTION} Your local drafts stay in this browser’s storage.`}
            ledeWidth="full"
            layout="listing"
          />
          <OpenNotebookFile host={host} />
        </>
      }
    >
      {host.slots?.frontPage}
    </PageFrame>
  );
}
