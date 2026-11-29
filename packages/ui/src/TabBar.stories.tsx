import type {Meta, StoryObj} from '@storybook/react-vite';
import {userEvent, within} from 'storybook/test';

import {Example, focusByKeyboard, Row} from '#/storybook.fixture.tsx';
import {TabBar} from '#/TabBar.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/TabBar',
  component: TabBar,
  args: {
    label: 'Editors',
    defaultValue: 'typescript',
    tabs: [
      {value: 'typescript', label: 'TypeScript', panel: <p>The cell's script.</p>},
      {value: 'html', label: 'HTML', panel: <p>The view's markup.</p>},
      {value: 'css', label: 'CSS', panel: <p>The view's styles.</p>}
    ]
  },
  parameters: {controls: {include: ['label']}}
} satisfies Meta<typeof TabBar<string>>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A tab's count of problems beside its label. */
export const Problems: Story = {
  args: {
    tabs: [
      {value: 'typescript', label: 'TypeScript', panel: <p>The cell's script.</p>},
      {value: 'html', label: 'HTML', panel: <p>The view's markup.</p>, problemCount: 3}
    ]
  }
};

/** A tab's label takes the pointer, since its radio is out of sight. */
export const Hovered: Story = {
  play: async ({canvasElement}) => {
    await userEvent.hover(within(canvasElement).getByText('HTML', {exact: true}));
  }
};

export const Focused: Story = {play: focusByKeyboard};

/** Branch-only candidates, sharing the same selection and keyboard behavior. */
export const HoverCandidates: Story = {
  render: args => (
    <Row>
      <Example label="A · Hover tint">
        <TabBar {...args} />
      </Example>
      <Example label="B · Neutral underline">
        <div data-tab-hover="underline">
          <TabBar {...args} />
        </div>
      </Example>
    </Row>
  )
};
