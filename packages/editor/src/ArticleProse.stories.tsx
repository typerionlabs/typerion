import type {Meta, StoryObj} from '@storybook/react-vite';
import {within} from 'storybook/test';

import {ArticleProse} from '#/ArticleProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

const SOURCE =
  '## Results\n\nA prepared reader keeps **Markdown** and $x^2$ readable.\n\nA supporting note[^detail].\n\n[^detail]: Supporting detail.';

const meta = {
  title: 'Editor/ArticleProse',
  component: ArticleProse,
  args: {source: SOURCE, marks: {notes: new Map([['detail', 1]]), citations: new Map()}},
  loaders: [async ({args}) => ({prepared: await renderTextTemplate(args.source)})],
  render: (args, {loaded}) => <ArticleProse {...args} prepared={loaded.prepared} />,
  parameters: {controls: {disable: true}},
  decorators: [
    Story => (
      <main>
        <h1>Article text</h1>
        <Story />
      </main>
    )
  ]
} satisfies Meta<typeof ArticleProse>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Prepared: Story = {
  play: async ({canvasElement}) => {
    await within(canvasElement).findByRole('heading', {name: 'Results'});
  }
};

export const ReadableFailures: Story = {
  args: {source: '## Drawing failure\n\n```dot\ndigraph { a -> }\n```'},
  play: async ({canvasElement}) => {
    await within(canvasElement).findByRole('status', {}, {timeout: 30_000});
  }
};
