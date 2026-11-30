import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import type {CSSProperties} from 'react';

import {ResizeHandle} from '#/ResizeHandle.tsx';
import {SIDEBAR_WIDTH} from '#/sidebarSizing.ts';
import {focusByKeyboard, hoverFirst} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta: Meta<typeof ResizeHandle> = {
  title: 'UI/ResizeHandle',
  component: ResizeHandle,
  parameters: {controls: {disable: true}},
  render: () => <HandleDemo />
};

export default meta;
type Story = StoryObj<typeof meta>;
export const Resting: Story = {};
export const Hovered: Story = {play: context => hoverFirst(context, 'separator')};
export const Focused: Story = {play: focusByKeyboard};

/*
 * Helpers.
 */

function HandleDemo() {
  const [width, setWidth] = useState<number>(SIDEBAR_WIDTH.default);
  return (
    <div
      id="sidebar-demo"
      className={css({
        position: 'relative',
        width: 'var(--demo-width)',
        height: 'sidePanel',
        backgroundColor: 'surface',
        borderInlineEndWidth: 'control',
        borderInlineEndStyle: 'solid',
        borderInlineEndColor: 'border',
        padding: 'sidePanel'
      })}
      style={{'--demo-width': `${width}px`} as CSSProperties}
    >
      <p>Notebooks</p>
      <ResizeHandle
        label="Resize sidebar"
        controls="sidebar-demo"
        value={width}
        min={SIDEBAR_WIDTH.min}
        max={SIDEBAR_WIDTH.max}
        step={SIDEBAR_WIDTH.step}
        onResize={next => setWidth(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, next)))}
      />
    </div>
  );
}
