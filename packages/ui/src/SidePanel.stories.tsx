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
  title: 'UI/SidePanel',
  component: SidePanel,
  args: {title: 'Publish', isOpen: false, onClose: () => undefined, children: undefined},
  parameters: {controls: {disable: true}, layout: 'fullscreen'},
  render: () => <PanelDemo />
} satisfies Meta<typeof SidePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A panel opened by a press. It pushes while the page can split its cells, covers at intermediate
 * widths, and becomes a sheet on a phone.
 */
export const Beside: Story = {name: 'Open', play: context => clickFirst(context, 'button')};

/*
 * Styles.
 */

const row = css({display: 'flex', alignItems: 'flex-start'});

const page = css({flex: '1', minWidth: 'none', padding: 'sheet'});

const header = css({
  height: 'pageBar',
  display: 'flex',
  alignItems: 'center',
  paddingInline: 'sheet',
  borderBottomWidth: 'sidePanel',
  borderBottomStyle: 'solid',
  borderBottomColor: 'border',
  backgroundColor: 'surface'
});

/*
 * Helpers.
 */

function PanelDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <header className={header}>
        <Button onPress={() => setIsOpen(true)}>Publish</Button>
      </header>
      <div className={row}>
        <main className={page}>
          <p>The notebook’s page, which an open panel pushes over where the window has room.</p>
        </main>
        <SidePanel title="Publish" isOpen={isOpen} onClose={() => setIsOpen(false)}>
          <p>Anyone with the link can read it for 7 days.</p>
        </SidePanel>
      </div>
    </>
  );
}
