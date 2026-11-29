import type {Meta, StoryObj} from '@storybook/react-vite';

import {INDEX_SECTIONS} from '#/libraryIndex.fixture.ts';
import {LibraryIndex} from '#/LibraryIndex.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'Editor/LibraryIndex',
  component: LibraryIndex,
  // A story renders on the client, where no server markup runs the first row's preload.
  args: {sections: INDEX_SECTIONS, Script: () => undefined},
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof LibraryIndex>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Sections: Story = {};
