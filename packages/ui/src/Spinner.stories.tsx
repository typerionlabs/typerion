import type {Meta, StoryObj} from '@storybook/react-vite';

import {NavigationProgress, PendingLabel, Spinner} from '#/Spinner.tsx';
import {Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  component: PendingLabel,
  args: {isPending: true, placement: 'trailing', children: 'Saving…'},
  argTypes: {placement: {control: 'inline-radio', options: ['leading', 'trailing']}},
  parameters: {controls: {include: ['isPending', 'placement', 'children']}},
  render: args => (
    <Row>
      <PendingLabel {...args} />
      <Spinner />
    </Row>
  )
} satisfies Meta<typeof PendingLabel>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A spinner shows only once work outlasts a moment, beside the words that name the wait. */
export const Pending: Story = {};

export const Navigation: Story = {
  parameters: {controls: {include: []}},
  render: () => <NavigationProgress isPending />
};
