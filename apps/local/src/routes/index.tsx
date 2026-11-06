import {createFileRoute} from '@tanstack/react-router';
import {Button, closeGlyph, IconButton} from '@typerionlabs/ui';

import {css, cx} from '#styled-system/css/index.js';

/*
 * Components.
 */

export const Route = createFileRoute('/')({
  component: Home
});

function Home() {
  return (
    <main className={css({display: 'flex', flexWrap: 'wrap'})}>
      <ControlsPanel mode="light" />
      <ControlsPanel mode="dark" />
    </main>
  );
}

/** The controls in one mode, pinned by its class whatever the system's scheme. */
function ControlsPanel({mode}: {mode: 'light' | 'dark'}) {
  return (
    <section
      className={cx(
        mode,
        css({
          display: 'flex',
          flex: '1',
          alignItems: 'center',
          gap: 'control.gap',
          padding: 'control.inline',
          backgroundColor: 'page',
          color: 'text'
        })
      )}
    >
      <Button variant="primary">Run all</Button>
      <Button>Share</Button>
      <Button variant="quiet">Cancel</Button>
      <IconButton glyph={closeGlyph} label="Close" variant="quiet" />
    </section>
  );
}
