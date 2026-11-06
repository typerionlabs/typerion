import type {Meta, StoryObj} from '@storybook/react-vite';
import {useId, useState} from 'react';

import {Button} from '#/Button.tsx';
import {closeGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {Sheet} from '#/Sheet.tsx';
import {clickFirst} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta = {
  component: Sheet,
  args: {
    side: 'start',
    isOpen: false,
    onOpenChange: () => undefined,
    label: {text: 'Your notebooks'},
    children: undefined
  },
  parameters: {controls: {disable: true}},
  render: () => <DrawerDemo />
} satisfies Meta<typeof Sheet>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The notebooks drawer on a phone, from the start edge, opened by a press. */
export const Drawer: Story = {play: context => clickFirst(context, 'button')};

/**
 * A side panel on a window too narrow to keep a column beside it, from the end edge, named by its heading.
 */
export const Panel: Story = {
  render: () => <PanelDemo />,
  play: context => clickFirst(context, 'button')
};

/*
 * Helpers.
 */

function DrawerDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Notebooks</Button>
      <Sheet side="start" isOpen={isOpen} onOpenChange={setIsOpen} label={{text: 'Your notebooks'}}>
        <div className={css({display: 'flex', justifyContent: 'flex-end'})}>
          <IconButton glyph={closeGlyph} label="Close notebooks" slot="close" />
        </div>
        <span>Orbits</span>
        <span>Launch windows</span>
      </Sheet>
    </>
  );
}

function PanelDemo() {
  const [isOpen, setIsOpen] = useState(false);
  const headingId = useId();
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Dependencies</Button>
      <Sheet side="end" isOpen={isOpen} onOpenChange={setIsOpen} label={{headingId}}>
        <div className={css({display: 'flex', alignItems: 'center', gap: 'control.inline'})}>
          <h2 id={headingId} className={css({flex: '1', fontSize: 'label', fontWeight: 'label'})}>
            Dependencies
          </h2>
          <IconButton glyph={closeGlyph} label="Close panel" slot="close" />
        </div>
        <span>numpy 2.3.1</span>
      </Sheet>
    </>
  );
}
