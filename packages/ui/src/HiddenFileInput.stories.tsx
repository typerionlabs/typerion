import type {Meta, StoryObj} from '@storybook/react-vite';
import {useRef, useState} from 'react';

import {Button} from '#/Button.tsx';
import {HiddenFileInput} from '#/HiddenFileInput.tsx';
import {Menu, MenuItem, MenuTrigger} from '#/Menu.tsx';

/*
 * Constants.
 */

const meta: Meta<typeof HiddenFileInput> = {
  title: 'UI/HiddenFileInput',
  component: HiddenFileInput,
  parameters: {controls: {disable: true}},
  render: () => <MenuPicker />
};
export default meta;
type Story = StoryObj;

export const MenuSelection: Story = {};

/*
 * Components.
 */

function MenuPicker() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [filename, setFilename] = useState<string>();
  return (
    <>
      <MenuTrigger>
        <Button>Table</Button>
        <Menu onAction={() => inputRef.current?.click()}>
          <MenuItem id="import">Import table…</MenuItem>
        </Menu>
      </MenuTrigger>
      <HiddenFileInput
        accept={['.csv', '.tsv']}
        count="one"
        inputRef={inputRef}
        onSelect={files => setFilename(files[0]?.name)}
      />
      <p role="status">{filename}</p>
    </>
  );
}
