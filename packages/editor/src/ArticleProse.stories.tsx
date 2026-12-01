import type {Meta, StoryObj} from '@storybook/react-vite';
import {within} from 'storybook/test';

import {ArticleProse} from '#/ArticleProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';

/** Characters Michroma lacks or draws as other text, which headings take from the body face. */
const HEADING_SYMBOLS_SOURCE = [
  '## Only 90% busy at 20°C, for 1½ hours',
  '### Prices: €12, 5¢, £3 and ¥4',
  '#### Rates: 5‰, ± 2, x ≤ 3 ≥ 1 ≠ 0 ≈ √2, ∞',
  '##### Arrows → ← ↑ ↓, and α β Δ σ µ',
  '###### Fractions ¼ ½ ¾, x² y³'
].join('\n\n');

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

export const HeadingSymbols: Story = {
  args: {source: HEADING_SYMBOLS_SOURCE},
  play: async ({canvasElement}) => {
    await within(canvasElement).findByRole('heading', {name: /Only 90% busy/});
  }
};
