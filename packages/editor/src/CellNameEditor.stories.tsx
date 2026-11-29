import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {expect, userEvent, within} from 'storybook/test';

import {CellNameEditor} from '#/CellNameEditor.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof CellNameEditor> = {
  title: 'Editor/CellNameEditor',
  component: CellNameEditor,
  parameters: {controls: {disable: true}},
  args: {name: 'amount', isEditing: false},
  render: args => <NameStory {...args} />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Focused: Story = {
  play: async ({canvasElement}) => {
    within(canvasElement).getByRole('button', {name: 'amount'}).focus();
    await userEvent.keyboard('{Tab}{Shift>}{Tab}{/Shift}');
  }
};
export const Editing: Story = {args: {isEditing: true}};
export const NameTaken: Story = {
  name: 'Name taken',
  args: {isEditing: true},
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox', {name: 'Cell name'});
    await userEvent.clear(input);
    await userEvent.type(input, 'settings');
    await expect(canvas.getByRole('alert')).toHaveTextContent('This name is already taken.');
  }
};

/*
 * Components.
 */

function NameStory(args: Parameters<typeof CellNameEditor>[0]) {
  const [name, setName] = useState(args.name);
  const [isEditing, setIsEditing] = useState(args.isEditing);
  const validate = (next: string) => (next === 'settings' ? 'This name is already taken.' : undefined);
  return (
    <main>
      <CellNameEditor
        name={name}
        isEditing={isEditing}
        onEditingChange={state => setIsEditing(state === 'open')}
        validate={validate}
        onRename={next => {
          const problem = validate(next);
          if (problem === undefined) {
            setName(next);
          }
          return problem;
        }}
      />
    </main>
  );
}
