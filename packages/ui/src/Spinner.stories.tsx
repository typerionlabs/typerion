import type {Meta, StoryObj} from '@storybook/react-vite';

import {Button} from '#/Button.tsx';
import {PendingLabel, Spinner} from '#/Spinner.tsx';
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
      <Button variant="primary">
        <PendingLabel {...args} />
      </Button>
      <span>
        <PendingLabel isPending placement="leading">
          Checking
        </PendingLabel>
      </span>
      <Spinner />
    </Row>
  )
} satisfies Meta<typeof PendingLabel>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A spinner shows only once work outlasts a moment, beside the words that name the wait. */
export const Pending: Story = {};
