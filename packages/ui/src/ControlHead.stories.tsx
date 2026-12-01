import type {Meta, StoryObj} from '@storybook/react-vite';

import {ControlHead} from '#/ControlHead.tsx';
import {ResetButton} from '#/ResetButton.tsx';
import {css} from '#styled-system/css/index.js';
import {controlHead} from '#styled-system/recipes/index.js';

/*
 * Constants.
 */

const meta = {
  title: 'UI/ControlHead',
  component: ControlHead,
  args: {name: <Name text="Smoothing" />},
  parameters: {controls: {disable: true}},
  render: args => (
    <div className={css({width: 'controlColumn'})}>
      <ControlHead {...args} />
    </div>
  )
} satisfies Meta<typeof ControlHead>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A control with nothing to show beside its name, such as a text field. */
export const NameOnly: Story = {name: 'Name only'};

/** A control the author set, which a reader can return to. */
export const WithReset: Story = {
  name: 'With Reset',
  args: {
    name: <Name text="Week of" />,
    end: <ResetButton name="Week of" isAtDefault={false} onReset={() => undefined} />
  }
};

/** A slider's typed value, then its Reset, both at the row's end. */
export const WithValueAndReset: Story = {
  name: 'With value and Reset',
  args: {
    end: (
      <>
        <span className={css({fontFamily: 'code', fontSize: 'authorControl', color: 'accent'})}>0.35</span>
        <ResetButton name="Smoothing" isAtDefault={false} onReset={() => undefined} />
      </>
    )
  }
};

/** A name too long to share its row keeps every word, and its Reset drops under it to the row's end. */
export const LongName: Story = {
  name: 'Long name',
  args: {
    name: <Name text="Average daily temperature" />,
    end: <ResetButton name="Average daily temperature" isAtDefault={false} onReset={() => undefined} />
  }
};

/*
 * Components.
 */

function Name({text}: {text: string}) {
  return <span className={controlHead().name}>{text}</span>;
}
