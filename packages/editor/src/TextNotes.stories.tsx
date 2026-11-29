import type {Meta, StoryObj} from '@storybook/react-vite';
import {within} from 'storybook/test';

import {TextNotes} from '#/TextNotes.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

const SOURCE = 'This body belongs elsewhere.\n\n[^detail]: Supporting detail with $x^2$.';

const meta = {
  title: 'Editor/TextNotes',
  component: TextNotes,
  args: {
    source: SOURCE,
    prepared: await renderTextTemplate(SOURCE),
    marks: {notes: new Map([['detail', 1]]), citations: new Map()}
  },
  parameters: {controls: {disable: true}},
  decorators: [
    Story => (
      <main>
        <h1>Notes</h1>
        <Story />
      </main>
    )
  ]
} satisfies Meta<typeof TextNotes>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText(/Supporting detail/);
  }
};
