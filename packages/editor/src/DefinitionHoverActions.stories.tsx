import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {DefinitionHoverActions} from '#/DefinitionHoverActions.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof DefinitionHoverActions> = {
  title: 'Editor/DefinitionHoverActions',
  component: DefinitionHoverActions,
  parameters: {controls: {disable: true}},
  render: () => <ActionsStory />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};

/*
 * Components.
 */

function ActionsStory() {
  const [action, setAction] = useState('');
  return (
    <main>
      <DefinitionHoverActions onDefinition={() => setAction('Definition requested.')} />
      <p role="status">{action}</p>
    </main>
  );
}
