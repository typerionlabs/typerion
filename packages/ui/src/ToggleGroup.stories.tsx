import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {ToggleGroup} from '#/ToggleGroup.tsx';

const meta = {
  title: 'UI/ToggleGroup',
  component: ToggleGroup,
  parameters: {controls: {disable: true}},
  render: () => <Example />
} satisfies Meta<typeof ToggleGroup>;

export default meta;
type Story = StoryObj;
export const Empty: Story = {};
export const Selected: Story = {render: () => <Example initial="codex" />};

function Example({initial}: {initial?: string}) {
  const [selected, setSelected] = useState(initial);
  return (
    <ToggleGroup
      label="Choose your agent"
      selected={selected}
      options={[
        {id: 'claude-code', label: 'Claude Code'},
        {id: 'codex', label: 'Codex'},
        {id: 'other', label: 'Other agent'}
      ]}
      onChange={setSelected}
    />
  );
}
