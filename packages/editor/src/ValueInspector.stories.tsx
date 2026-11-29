import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {within} from 'storybook/test';

import {InspectorHint} from '#/hintStories.fixture.tsx';
import {ValueInspector} from '#/ValueInspector.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof ValueInspector> = {
  title: 'Editor/ValueInspector',
  component: ValueInspector,
  parameters: {controls: {disable: true}},
  decorators: [
    Story => (
      <main>
        <Story />
      </main>
    )
  ],
  render: () => <InspectorStory />
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Expanded: Story = {
  render: () => <InspectorStory initialExpansion="expanded" />,
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('"Seattle"');
  }
};
export const Gone: Story = {
  render: () => <InspectorHint outcome="gone" />,
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('This value is no longer available. Run the cell again.');
  }
};
export const Unanswered: Story = {
  render: () => <InspectorHint outcome="unanswered" />,
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('This value didn’t load. Close it and open it again.');
  }
};
export const WaitingForRuntime: Story = {
  name: 'Waiting for runtime',
  render: () => <InspectorHint outcome="loading" />,
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('Opens once the notebook runs.');
  }
};
export const RuntimeUnavailable: Story = {
  name: 'Runtime unavailable',
  render: () => <InspectorHint outcome="unreachable" />,
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('This notebook couldn’t run, so this value can’t open.');
  }
};

/*
 * Components.
 */

function InspectorStory({initialExpansion = 'collapsed'}: {initialExpansion?: 'collapsed' | 'expanded'}) {
  const [expandedIds, onExpandedChange] = useState<ReadonlySet<string>>(
    () => new Set(initialExpansion === 'expanded' ? [JSON.stringify(['forecast'])] : [])
  );
  return (
    <ValueInspector
      cellName="weather"
      label="Forecast"
      run={{
        completedRevision: 1,
        exports: [{name: 'forecast', preview: '{city: "Seattle"}', isExpandable: true}]
      }}
      inspection={{
        runtimeLoad: 'ready',
        expandedIds,
        onExpandedChange,
        onInspect: async () => ({
          outcome: 'children',
          entries: [{label: 'city', preview: '"Seattle"'}],
          totalCount: 1
        })
      }}
    />
  );
}
