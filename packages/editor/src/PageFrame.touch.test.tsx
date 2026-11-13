import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {downloadGlyph, linkGlyph, playGlyph, shareGlyph} from '@typerionlabs/ui';
import {tapFinger} from '@typerionlabs/ui/testing/pointer';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {AppProvider} from '#/AppProvider.tsx';
import {DraftTitleMenu} from '#/DraftTitleMenu.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {SaveStatus} from '#/SaveStatus.tsx';
import type {NotebookMode} from '#/types/chrome.ts';

/*
 * Constants.
 */

const PHONE_WIDTH_PX = 320;
const TOUCH_TARGET_PX = 44;
const TITLE = 'The outer moons of Jupiter and Saturn, measured and compared by size';

/*
 * Tests.
 */

test("on a touch screen each row of the phone's ⋮ is a finger's reach and Preview changes mode", async () => {
  const screen = await render(<PhoneFrame />);
  const trigger = screen.getByRole('button', {name: 'More actions'});
  expect(trigger.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  const title = screen.getByRole('button', {name: TITLE, exact: true}).element();
  const label = title.querySelector('span');
  if (label?.firstChild === null || label?.firstChild === undefined) {
    throw new Error('The title has no text.');
  }
  const firstLetter = document.createRange();
  firstLetter.setStart(label.firstChild, 0);
  firstLetter.setEnd(label.firstChild, 1);
  expect(firstLetter.getBoundingClientRect().left).toBeGreaterThanOrEqual(title.getBoundingClientRect().left);
  expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
    screen.getByText('Not saved', {exact: true}).element().getBoundingClientRect().left
  );
  await tapFinger(trigger.element());
  await expect.element(screen.getByRole('menu')).toBeVisible();

  for (const name of ['Edit', 'Preview']) {
    expect(
      screen.getByRole('menuitemradio', {name, exact: true}).element().getBoundingClientRect().height
    ).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  for (const name of ['Download', 'Run all', 'Share', 'Copy link', 'Publish', /mode/]) {
    expect(
      screen.getByRole('menuitem', {name}).element().getBoundingClientRect().height
    ).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }

  await tapFinger(screen.getByRole('menuitemradio', {name: 'Preview', exact: true}).element());
  await expect.element(screen.getByText('In read mode')).toBeVisible();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
});

/*
 * Helpers.
 */

function PhoneFrame() {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  const [mode, setMode] = useState<NotebookMode>('edit');
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <div style={{width: PHONE_WIDTH_PX}}>
        <PageFrame
          title={TITLE}
          titleMenu={
            <DraftTitleMenu
              id={SAMPLE_ID}
              title={TITLE}
              store={host.store}
              download={undefined}
              access={undefined}
            />
          }
          status={
            <SaveStatus
              saveState={{kind: 'failed', message: "This browser's storage is full.", retry: 'later'}}
              notebookId={SAMPLE_ID}
              store={host.store}
              confirmedAt={undefined}
            />
          }
          modes={{mode, onModeChange: setMode, isDisabled: false}}
          actions={[
            {id: 'download', label: 'Download', glyph: downloadGlyph, onAction: () => undefined},
            {id: 'run', label: 'Run all', glyph: playGlyph, shape: 'icon', onAction: () => undefined},
            {id: 'share', label: 'Share', glyph: shareGlyph, shape: 'icon', onAction: () => undefined},
            {id: 'link', label: 'Copy link', glyph: linkGlyph, shape: 'icon', onAction: () => undefined}
          ]}
          primary={{id: 'publish', label: 'Publish', onAction: () => undefined}}
        >
          <p>{`In ${mode} mode`}</p>
        </PageFrame>
      </div>
    </AppProvider>
  );
}
