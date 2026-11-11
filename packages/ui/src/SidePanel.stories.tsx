import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {Button} from '#/Button.tsx';
import {SidePanel} from '#/SidePanel.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  component: SidePanel,
  args: {title: 'Publish', isOpen: false, onClose: () => undefined, children: undefined},
  parameters: {controls: {disable: true}},
  render: () => <PanelDemo />
} satisfies Meta<typeof SidePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A panel beside the page, opened by a press. It docks beside the page on a wide window, lays over it
 * on a narrower one, and is a sheet over the window on a phone.
 */
export const Beside: Story = {play: context => clickFirst(context, 'button')};

/*
 * Styles.
 */

const row = css({display: 'flex', alignItems: 'flex-start'});

const page = css({flex: '1', minWidth: 'none', padding: 'sheet'});

/*
 * Helpers.
 */

function PanelDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className={row}>
      <main className={page}>
        <Button onPress={() => setIsOpen(true)}>Publish</Button>
        <p>The notebook’s page, which an open panel pushes over where the window has room.</p>
      </main>
      <SidePanel title="Publish" isOpen={isOpen} onClose={() => setIsOpen(false)}>
        <p>Anyone with the link can read it for 7 days.</p>
      </SidePanel>
    </div>
  );
}
