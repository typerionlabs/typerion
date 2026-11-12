import type {Meta, StoryObj} from '@storybook/react-vite';
import {useId, useState} from 'react';

import {Button} from '#/Button.tsx';
import type {ChosenFile} from '#/fileChoice.ts';
import {FileField} from '#/FileField.tsx';
import type {FileFieldProps} from '#/FileField.tsx';
import {focusByKeyboard} from '#/storybook.fixture.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Types.
 */

type DemoProps = Pick<FileFieldProps, 'accept' | 'count' | 'isDisabled'> & {initial: readonly ChosenFile[]};

/*
 * Constants.
 */

const meta = {
  component: FileFieldDemo,
  args: {accept: ['.csv', '.tsv'], count: 'one', initial: []},
  parameters: {controls: {disable: true}}
} satisfies Meta<typeof FileFieldDemo>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Empty: a zone to drop a table on, or its button, and the types it takes. */
export const Empty: Story = {};

/** Holding a file: its name and size, with Replace and Remove. */
export const Chosen: Story = {
  render: () => (
    <FileFieldDemo
      accept={['.csv', '.tsv']}
      count="one"
      initial={[{name: 'launches-2026.csv', size: 48_213, type: 'text/csv'}]}
    />
  )
};

export const Disabled: Story = {
  render: () => (
    <FileFieldDemo
      accept={['.csv', '.tsv']}
      count="one"
      initial={[{name: 'launches-2026.csv', size: 48_213, type: 'text/csv'}]}
      isDisabled
    />
  )
};

/** Photos, several at once, so large together that reading them may be slow. */
export const LargePhotos: Story = {
  render: () => (
    <FileFieldDemo
      accept={['image/*']}
      count="several"
      initial={[
        {name: 'pad-39a.jpg', size: 14_200_000, type: 'image/jpeg'},
        {name: 'booster-catch.jpg', size: 12_900_000, type: 'image/jpeg'}
      ]}
    />
  )
};

/** The choose button takes the file input's focus ring, and a copied file can be pasted there. */
export const Focused: Story = {play: focusByKeyboard};

/** Its button alone, beside a button it looks the same as, for a page that takes a dropped file itself. */
export const ButtonAlone: Story = {
  render: () => (
    <div className={css({display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'control.gap'})}>
      <Button>New notebook</Button>
      <FileField
        presentation="button"
        label="Open…"
        accept={['.typerion.md']}
        count="one"
        value={[]}
        onChange={() => undefined}
      />
    </div>
  )
};

/*
 * Helpers.
 */

function FileFieldDemo({accept, count, initial, isDisabled}: DemoProps) {
  const labelId = useId();
  const [value, setValue] = useState<readonly ChosenFile[]>(initial);
  return (
    <div className={css({display: 'grid', gap: 'authorControl.name', maxWidth: 'splitColumn'})}>
      <span id={labelId} className={css({fontFamily: 'code', fontSize: 'authorControl'})}>
        launches
      </span>
      <FileField
        labelId={labelId}
        accept={accept}
        count={count}
        value={value}
        onChange={setValue}
        isDisabled={isDisabled}
      />
    </div>
  );
}
