import type {Meta, StoryObj} from '@storybook/react-vite';
import {useId, useState} from 'react';

import {DisclosureButton} from '#/DisclosureButton.tsx';
import type {DisclosureButtonProps} from '#/DisclosureButton.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/DisclosureButton',
  component: DisclosureButton,
  args: {
    label: 'Options for column day',
    controls: 'day-options',
    isExpanded: false,
    isSet: false
  },
  parameters: {controls: {include: ['label', 'isSet']}},
  render: args => <DisclosureExample {...args} />
} satisfies Meta<typeof DisclosureButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Expanded: Story = {args: {isExpanded: true}};

export const Set: Story = {args: {isSet: true}};

/*
 * Helpers.
 */

function DisclosureExample({isExpanded, ...props}: DisclosureButtonProps) {
  const [isOpen, setOpen] = useState(isExpanded);
  const panelId = useId();
  return (
    <div>
      <DisclosureButton {...props} controls={panelId} isExpanded={isOpen} onPress={() => setOpen(!isOpen)} />
      {isOpen && <div id={panelId}>Options for this column.</div>}
    </div>
  );
}
