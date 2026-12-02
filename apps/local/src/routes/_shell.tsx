import {createFileRoute, Outlet, useParams} from '@tanstack/react-router';
import {AppShell} from '@typerionlabs/editor/app';

import {ShellPageError} from '#/PageError.tsx';

/*
 * Components.
 */

/**
 * The one shell every page sits in, so moving between pages keeps its sidebar, scroll and open menus
 * rather than drawing a new one. The current notebook is the draft the matched page edits, if any.
 */
export const Route = createFileRoute('/_shell')({
  component: Shell,
  errorComponent: ShellPageError
});

function Shell() {
  const {id} = useParams({strict: false});
  return (
    <AppShell currentId={id}>
      <Outlet />
    </AppShell>
  );
}
