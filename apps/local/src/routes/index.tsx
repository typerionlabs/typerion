import {createFileRoute} from '@tanstack/react-router';
import {AppShell} from '@typerionlabs/editor';

import {OpenNotebookFile} from '#/OpenNotebookFile.tsx';
import {css} from '#styled-system/css/index.js';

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
      <h1 className={title}>Typerion</h1>
      <p className={lede}>Interactive notebooks in your browser, kept in this browser’s storage.</p>
      <OpenNotebookFile host={host} />
    </AppShell>
  );
}

/*
 * Styles.
 */

const title = css({fontFamily: 'heading', fontSize: 'title', fontWeight: 'title', color: 'text'});

const lede = css({fontSize: 'note', color: 'text.muted'});
