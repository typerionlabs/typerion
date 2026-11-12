import type {Meta, StoryObj} from '@storybook/react-vite';

import {INDEX_SECTIONS} from '#/libraryIndex.fixture.ts';
import {LibraryIndex} from '#/LibraryIndex.tsx';

/*
 * Constants.
 */

const meta = {
  component: LibraryIndex,
  args: {sections: INDEX_SECTIONS},
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof LibraryIndex>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Sections: Story = {};
