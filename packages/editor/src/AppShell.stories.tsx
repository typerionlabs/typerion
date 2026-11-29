import type {Meta, StoryObj} from '@storybook/react-vite';
import {useLayoutEffect} from 'react';
import type {ComponentProps, ReactNode} from 'react';
import {userEvent, within} from 'storybook/test';

import {AppShell} from '#/AppShell.tsx';
import {SAMPLE_ID} from '#/host.fixture.ts';
import {restoreSidebarChoice, SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import {AppStoryHost} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type ShellStoryArgs = ComponentProps<typeof AppShell> & {preference: string};

/*
 * Constants.
 */

const meta: Meta<ShellStoryArgs> = {
  title: 'Editor/AppShell',
  component: AppShell,
  parameters: {controls: {disable: true}, layout: 'fullscreen'},
  args: {currentId: SAMPLE_ID, preference: 'open'},
  render: ({preference, ...args}) => (
    <SidebarStoryPreference value={preference}>
      <AppStoryHost>
        {() => (
          <AppShell {...args}>
            <header
              data-page-bar
              className={css({
                height: 'pageBar',
                display: 'flex',
                alignItems: 'center',
                paddingInline: 'pageBar.inline'
              })}
            >
              <SidebarToggle />
            </header>
            <h1>Notebook workspace</h1>
          </AppShell>
        )}
      </AppStoryHost>
    </SidebarStoryPreference>
  )
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const NoNotebookSelected: Story = {name: 'No notebook selected', args: {currentId: undefined}};
export const MinimumWidth: Story = {args: {preference: 'open:232'}};
export const MaximumWidth: Story = {args: {preference: 'open:420'}};
export const Collapsed: Story = {args: {preference: 'closed'}};
export const Peeked: Story = {
  args: {preference: 'closed:288'},
  play: async ({canvasElement}) => {
    if (window.matchMedia(SIDEBAR_CHROME.columnQuery).matches) {
      await userEvent.hover(within(canvasElement).getByRole('button', {name: 'Show sidebar'}));
    }
  }
};

/*
 * Helpers.
 */

function SidebarStoryPreference({value, children}: {value: string; children: ReactNode}) {
  useLayoutEffect(() => prepareSidebarStory(value), [value]);
  return children;
}

/** @sideEffect Pins a story's browser preference and restores it when the story leaves. */
function prepareSidebarStory(value: string): () => void {
  const previous = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const root = document.documentElement;
  const markup = {
    sidebar: root.dataset.sidebar,
    sidebarDefault: root.dataset.sidebarDefault,
    width: root.style.getPropertyValue('--sidebar-width')
  };
  localStorage.setItem(SIDEBAR_CHROME.storageKey, value);
  restoreSidebarChoice(SIDEBAR_CHROME.storageKey, 'open');
  return () => {
    if (previous === null) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, previous);
    }
    for (const [key, stored] of Object.entries({
      sidebar: markup.sidebar,
      sidebarDefault: markup.sidebarDefault
    })) {
      if (stored === undefined) {
        delete root.dataset[key];
      } else {
        root.dataset[key] = stored;
      }
    }
    root.style.setProperty('--sidebar-width', markup.width);
  };
}
