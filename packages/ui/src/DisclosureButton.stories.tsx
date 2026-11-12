import type {Meta, StoryObj} from '@storybook/react-vite';

import {DisclosureButton} from '#/DisclosureButton.tsx';
import {Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  component: DisclosureButton,
  args: {
    label: 'Options for column day',
    controls: 'day-options',
    isExpanded: false,
    isSet: false
  },
  parameters: {controls: {include: ['label', 'isExpanded', 'isSet']}}
} satisfies Meta<typeof DisclosureButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** At rest, showing what it controls, and holding a setting while hidden. */
export const States: Story = {
  parameters: {controls: {disable: true}},
  render: args => (
    <Row>
      <DisclosureButton {...args} />
      <DisclosureButton {...args} isExpanded />
      <DisclosureButton {...args} isSet />
    </Row>
  )
};
