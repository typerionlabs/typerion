import {createFileRoute} from '@tanstack/react-router';
import {OpenNotebookFile, PageFrame, PageHeading} from '@typerionlabs/editor/app';
import {BrandMark} from '@typerionlabs/ui';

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
      heading={
        <>
          <PageHeading
            title="Typerion"
            lede="Interactive notebooks in your browser, with cells in TypeScript, Python, R, SQL and more. Your local drafts stay in this browser’s storage."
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
