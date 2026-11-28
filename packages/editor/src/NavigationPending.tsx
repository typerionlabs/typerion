import {NavigationProgress} from '@typerionlabs/ui';
import {useContext} from 'react';

import {AppContext} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {ShellContext} from '#/shellContext.ts';

/** Keeps app navigation in place while the router presents its pending boundary. */
export function NavigationPending() {
  const app = useContext(AppContext);
  const shell = useContext(ShellContext);
  if (app === undefined) {
    return <NavigationProgress />;
  }
  const page = (
    <PageFrame title="Typerion" barTitle="hidden">
      <NavigationProgress />
    </PageFrame>
  );
  // A nested route's pending boundary shares the shell that stays mounted around its outlet.
  return shell === undefined ? <AppShell currentId={undefined}>{page}</AppShell> : page;
}
