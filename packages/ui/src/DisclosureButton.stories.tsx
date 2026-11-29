import type {Meta, StoryObj} from '@storybook/react-vite';
import {useId, useState} from 'react';

import {DisclosureButton} from '#/DisclosureButton.tsx';
import type {DisclosureButtonProps} from '#/DisclosureButton.tsx';
import {Row} from '#/storybook.fixture.tsx';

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

/** At rest, showing what it controls, and holding a setting while hidden. */
export const States: Story = {
  parameters: {controls: {disable: true}},
  render: args => (
    <Row>
      <DisclosureExample {...args} />
      <DisclosureExample {...args} isExpanded />
      <DisclosureExample {...args} isSet />
    </Row>
  )
};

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
