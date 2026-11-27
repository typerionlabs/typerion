import {NavigationProgress} from '@typerionlabs/ui';
import {useContext} from 'react';

import {AppContext} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {PageFrame} from '#/PageFrame.tsx';

/** Keeps app navigation in place while the router presents its pending boundary. */
export function NavigationPending() {
  const app = useContext(AppContext);
  if (app === undefined) {
    return <NavigationProgress />;
  }
  return (
    <AppShell currentId={undefined}>
      <PageFrame title="Typerion" barTitle="hidden">
        <NavigationProgress />
      </PageFrame>
    </AppShell>
  );
}
