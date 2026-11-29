import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';

import {CellHeading} from '#/CellHeading.tsx';
import {IDLE_AUTHORING} from '#/fixableCell.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const meta: Meta<typeof CellHeading> = {
  title: 'Editor/CellHeading',
  component: CellHeading,
  parameters: {controls: {disable: true}},
  args: {cellName: 'amount', language: 'ts'},
  render: args => <HeadingStory {...args} />
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Python: Story = {args: {language: 'py'}};
export const R: Story = {args: {language: 'r'}};
export const Markdown: Story = {args: {language: 'md'}};
export const Data: Story = {args: {language: 'data'}};
export const Sql: Story = {name: 'SQL', args: {language: 'sql'}};

/*
 * Components.
 */

function HeadingStory(args: Parameters<typeof CellHeading>[0]) {
  const [cellName, setCellName] = useState(args.cellName);
  const [isRenaming, setIsRenaming] = useState(false);
  return (
    <main>
      <header className={css({display: 'flex', alignItems: 'center', gap: 'control.inline'})}>
        <CellHeading
          {...args}
          cellName={cellName}
          authoring={{
            ...IDLE_AUTHORING,
            isRenaming,
            onRenamingChange: state => setIsRenaming(state === 'open'),
            onRename: name => {
              setCellName(name);
              return undefined;
            }
          }}
        />
      </header>
    </main>
  );
}
