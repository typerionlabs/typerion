import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {userEvent, within} from 'storybook/test';

import {SymbolHoverActions} from '#/SymbolHoverActions.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof SymbolHoverActions> = {
  title: 'Editor/SymbolHoverActions',
  component: SymbolHoverActions,
  parameters: {controls: {disable: true}},
  render: () => <ActionsStory />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Hovered: Story = {
  play: async ({canvasElement}) => {
    await userEvent.hover(canvasElement);
    await userEvent.hover(within(canvasElement).getAllByRole('button')[0]!);
  }
};
export const Focused: Story = {
  play: async ({canvasElement}) => {
    within(canvasElement).getAllByRole('button')[0]!.focus();
    await userEvent.keyboard('{Tab}{Shift>}{Tab}{/Shift}');
  }
};

/*
 * Components.
 */

function ActionsStory() {
  const [action, setAction] = useState('');
  return (
    <main>
      <SymbolHoverActions
        onDefinition={() => setAction('Definition requested.')}
        onReferences={() => setAction('References requested.')}
        onRename={() => setAction('Rename requested.')}
      />
      <p role="status">{action}</p>
    </main>
  );
}
