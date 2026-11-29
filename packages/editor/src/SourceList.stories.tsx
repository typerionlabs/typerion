import type {Meta, StoryObj} from '@storybook/react-vite';
import {useRef} from 'react';
import {expect, userEvent, within} from 'storybook/test';

import {SourceList} from '#/SourceList.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof SourceList> = {
  title: 'Editor/SourceList',
  component: SourceList,
  render: () => <SourcesExample />,
  parameters: {controls: {disable: true}}
};

export default meta;

type Story = StoryObj<typeof meta>;

export const CitedSources: Story = {
  name: 'Cited sources',
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    const backlink = canvas.getByRole('button', {name: 'Back to where the text cites source 3'});
    await userEvent.click(backlink);
    await expect(canvas.getByText('A result based on source 3.')).toHaveFocus();
  }
};

/*
 * Components.
 */

function SourcesExample() {
  const citationRef = useRef<HTMLParagraphElement>(null);
  return (
    <main>
      <h1>Observations</h1>
      <p ref={citationRef} tabIndex={-1}>
        A result based on source 3.
      </p>
      <SourceList
        idPrefix="sources-story"
        citations={[
          {
            number: 3,
            source: {
              key: 'observations',
              authors: ['Milo Example', 'Open Observations Group'],
              title: 'A measured result',
              year: '2026',
              venue: 'Open observations',
              doi: '10.1000/example',
              licence: 'CC BY 4.0',
              note: 'Use the corrected table in the appendix.'
            }
          }
        ]}
        onBackToCitation={() => {
          citationRef.current?.focus({preventScroll: true});
          citationRef.current?.scrollIntoView({block: 'nearest'});
        }}
      />
    </main>
  );
}
