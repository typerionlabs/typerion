import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {userEvent, within} from 'storybook/test';

import {HoverActions} from '#/HoverActions.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof HoverActions> = {
  title: 'Editor/HoverActions',
  component: HoverActions,
  parameters: {controls: {disable: true}},
  args: {mode: 'symbols'},
  render: args => <ActionsStory mode={args.mode} />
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
export const DefinitionOnly: Story = {name: 'Definition only', args: {mode: 'definition'}};

/*
 * Components.
 */

function ActionsStory({mode}: {mode: 'symbols' | 'definition'}) {
  const [action, setAction] = useState('');
  return (
    <main>
      <HoverActions
        mode={mode}
        onDefinition={() => setAction('Definition requested.')}
        onReferences={() => setAction('References requested.')}
        onRename={() => setAction('Rename requested.')}
      />
      <p role="status">{action}</p>
    </main>
  );
}
