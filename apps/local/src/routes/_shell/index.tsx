import {createFileRoute, getRouteApi, ScriptOnce} from '@tanstack/react-router';
import {LibraryIndex, OpenNotebookRow, PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {computeIndexSections, LIBRARY_NODES, LIBRARY_SECTIONS} from '@typerionlabs/library';
import {Wordmark} from '@typerionlabs/ui';

import {computeHomeLede} from '#/lib/homeLede.ts';

/*
 * Components.
 */

const rootRoute = getRouteApi('__root__');

export const Route = createFileRoute('/_shell/')({
  component: Home
});

function Home() {
  const {host} = Route.useRouteContext();
  const {folder} = rootRoute.useLoaderData();
  return (
    <PageFrame
      title="Typerion"
      barTitle="hidden"
      heading={
        <>
          <PageHeading
            title={<Wordmark size="title" />}
            lede={computeHomeLede(folder === undefined ? 'browser' : 'folder')}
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
          id: section.id === 'languages' ? 'start-here' : section.id
        }))}
        Script={ScriptOnce}
      />
    </PageFrame>
  );
}
