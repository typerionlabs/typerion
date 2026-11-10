import {createFileRoute} from '@tanstack/react-router';
import {AppShell, OpenNotebookFile, PageFrame} from '@typerionlabs/editor/app';
import {BrandMark} from '@typerionlabs/ui';

import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const TITLE_MARK_SIZE = 44;

/*
 * Components.
 */

export const Route = createFileRoute('/')({
  component: Home
});

function Home() {
  const {host} = Route.useRouteContext();
  return (
    <AppShell currentId={undefined}>
      <PageFrame
        title="Typerion"
        heading={
          <>
            <h1 className={title}>
              <BrandMark size={TITLE_MARK_SIZE} />
              Typerion
            </h1>
            <p className={lede}>
              Interactive notebooks in your browser, with cells in TypeScript, Python, R, SQL and more. Your
              local drafts stay in this browser’s storage.
            </p>
            <OpenNotebookFile host={host} />
          </>
        }
      >
        {host.slots?.frontPage}
      </PageFrame>
    </AppShell>
  );
}

/*
 * Styles.
 */

const title = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 'hero.gap',
  fontFamily: 'heading',
  fontSize: 'title',
  fontWeight: 'title',
  color: 'text',
  overflowWrap: 'anywhere'
});

const lede = css({fontSize: 'note', color: 'text.muted', textWrap: 'balance', overflowWrap: 'break-word'});
