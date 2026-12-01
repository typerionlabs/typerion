import type {Meta, StoryObj} from '@storybook/react-vite';
import type {ControlDescriptor, ControlValue} from '@typerionlabs/runtime';
import {useState} from 'react';
import {userEvent, within} from 'storybook/test';

import {CellControls} from '#/CellControls.tsx';
import {NINE_CONTROLS} from '#/controlSet.fixture.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta: Meta<typeof CellControls> = {
  title: 'Editor/CellControls',
  component: CellControls,
  parameters: {controls: {disable: true}},
  args: {cellName: 'clock', controls: [{kind: 'play', id: 1, label: 'Clock', isPlaying: false}]},
  render: args => <ControlStory {...args} />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Clock: Story = {};
export const ClockFocused: Story = {
  name: 'Clock focused',
  play: async ({canvasElement}) => {
    const button = within(canvasElement).getByRole('button', {name: 'Play Clock'});
    button.focus();
    await userEvent.keyboard('{Tab}{Shift>}{Tab}{/Shift}');
    await within(document.body).findByRole('tooltip', {hidden: true});
  }
};
export const ClockPlaying: Story = {
  name: 'Clock playing',
  args: {controls: [{kind: 'play', id: 1, label: 'Clock', isPlaying: true}]}
};

/** As many columns as fit the width, each control spanning as many as it needs. */
export const NineControls: Story = {name: 'Nine controls', args: {cellName: 'week', controls: NINE_CONTROLS}};

/** Where one column fits, every control stacks at the full width. */
export const NineControlsStacked: Story = {
  name: 'Nine controls stacked',
  args: {cellName: 'week', controls: NINE_CONTROLS},
  render: args => (
    <div className={css({width: 'controlColumn'})}>
      <ControlStory {...args} />
    </div>
  )
};

/*
 * Components.
 */

function ControlStory({cellName, controls}: {cellName: string; controls: readonly ControlDescriptor[]}) {
  const [shown, setShown] = useState(controls);
  const [lastValue, setLastValue] = useState<ControlValue | undefined>();
  return (
    <main>
      <CellControls
        cellName={cellName}
        controls={shown}
        onChange={(controlId, value) => {
          setLastValue(value);
          if (typeof value === 'object' && value !== null && 'isPlaying' in value) {
            setShown(current =>
              current.map(control =>
                control.id === controlId && control.kind === 'play'
                  ? {...control, isPlaying: value.isPlaying}
                  : control
              )
            );
          }
        }}
      />
      <output>{lastValue === undefined ? '' : JSON.stringify(lastValue)}</output>
    </main>
  );
}
