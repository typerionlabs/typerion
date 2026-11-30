import type {Meta, StoryObj} from '@storybook/react-vite';
import {expect, waitFor, within} from 'storybook/test';

import {ELEMENT_MARKS, EVERY_ELEMENT} from '#/textElements.fixture.ts';
import {captureTextOutput} from '#/textOutput.fixture.ts';
import {TextProse} from '#/TextProse.tsx';

/*
 * Constants.
 */

const SOURCE = [
  '## A live notebook',
  '',
  '**${name}** counted ${count} observations. Values stay text, even when they contain **Markdown** or <HTML>.',
  '',
  'The formula $n = ${count}$ has accessible MathML. A source [@paper, p. 2] and a note [^detail] stay keyboard links.',
  '',
  '| Observation | Meaning |',
  '| --- | --- |',
  '| Live | Updated without a Markdown parse |',
  '',
  '```mermaid',
  'flowchart LR',
  'A["${name}"]',
  'B["${count} observations"]',
  'A --> B',
  '```',
  '',
  '```dot',
  'digraph { a[label="${name}"]; a -> b[label="${count} observations"] }',
  '```',
  '',
  '[^detail]: A note can cite [@paper] and use $x^2$, while ${literal} stays literal.'
].join('\n');

const meta = {
  title: 'Editor/TextProse',
  component: TextProse,
  args: {
    source: SOURCE,
    output: captureTextOutput(SOURCE, ['milo', '42', '42', 'milo', '42', 'milo', '42']),
    marks: {citations: new Map([['paper', 1]]), notes: new Map([['detail', 1]])}
  },
  parameters: {controls: {disable: true}},
  decorators: [
    Story => (
      <main>
        <h1>Text cells</h1>
        <Story />
        <section id="source-1" aria-label="Sources">
          <h2>Sources</h2>
          <p>Example source, page 2.</p>
        </section>
      </main>
    )
  ]
} satisfies Meta<typeof TextProse>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RichText: Story = {
  name: 'Rich text',
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('heading', {name: 'A live notebook'});
    await waitFor(() => expect(canvas.getAllByRole('img', {name: /diagram$/})).toHaveLength(2), {
      timeout: 30_000
    });
  }
};

export const PendingValues: Story = {
  name: 'Pending values',
  args: {source: '## Waiting for a run\n\nThe current value is ${value}.', output: undefined},
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('…');
  }
};

export const ReadableFailures: Story = {
  name: 'Readable failures',
  args: {source: '## An unfinished edit\n\n$\\frac{x$\n\n```dot\ndigraph { a -> }\n```'},
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText(/Graphviz can’t read/, {}, {timeout: 30_000});
  }
};

export const EveryElement: Story = {
  name: 'Every element',
  args: {source: EVERY_ELEMENT, output: undefined, marks: ELEMENT_MARKS},
  play: async ({canvasElement}) => {
    await within(canvasElement).findByRole('heading', {name: 'Markdown elements'});
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('checkbox', {name: 'Unchecked task with strong text'})
    ).toBeDisabled();
    await expect(await canvas.findByRole('checkbox', {name: 'Checked task with a guide link'})).toBeChecked();
    await waitFor(() => expect(canvas.getAllByRole('img', {name: /diagram$/})).toHaveLength(2), {
      timeout: 30_000
    });
  }
};
