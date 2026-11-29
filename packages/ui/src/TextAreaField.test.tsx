import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {TextAreaField} from '#/TextAreaField.tsx';

test('a multiline field keeps line breaks and its requested rows while typing', async () => {
  function Field() {
    const [value, setValue] = useState('');
    return (
      <TextAreaField label="Description" value={value} onChange={setValue} autoComplete="off" rows={3} />
    );
  }
  const screen = await render(<Field />);
  const field = screen.getByRole('textbox', {name: 'Description'});
  await userEvent.fill(field, 'First line\nSecond line');
  await expect.element(field).toHaveValue('First line\nSecond line');
  await expect.element(field).toHaveAttribute('rows', '3');
});
