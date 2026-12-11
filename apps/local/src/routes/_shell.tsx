import {createFileRoute, Outlet, useMatch, useParams} from '@tanstack/react-router';
import {AppShell} from '@typerionlabs/editor/app';

import {ShellPageError} from '#/PageError.tsx';

/*
 * Components.
 */

/**
 * The one shell every page sits in, so moving between pages keeps its sidebar, scroll and open menus
 * rather than drawing a new one. The current notebook is the draft or folder file the matched page edits,
 * if any.
 */
export const Route = createFileRoute('/_shell')({
  component: Shell,
  errorComponent: ShellPageError
});

function Shell() {
  const {id} = useParams({strict: false});
  const file = useMatch({from: '/_shell/files/$', shouldThrow: false});
  return (
    <AppShell currentId={id ?? file?.params._splat}>
      <Outlet />
    </AppShell>
  );
}
