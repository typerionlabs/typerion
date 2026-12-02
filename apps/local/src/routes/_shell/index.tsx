import {createFileRoute, ScriptOnce} from '@tanstack/react-router';
import {LibraryIndex, OpenNotebookRow, PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {computeIndexSections, LIBRARY_NODES, LIBRARY_SECTIONS} from '@typerionlabs/library';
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
          <OpenNotebookRow host={host} />
        </>
      }
    >
      <LibraryIndex
        sections={computeIndexSections(LIBRARY_SECTIONS, LIBRARY_NODES).map(section => ({
          ...section,
          id: section.heading.toLowerCase().replaceAll(' ', '-')
        }))}
        Script={ScriptOnce}
      />
    </PageFrame>
  );
}
