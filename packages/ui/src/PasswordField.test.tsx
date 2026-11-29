import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {PasswordField} from '#/PasswordField.tsx';

for (const autoComplete of ['current-password', 'new-password']) {
  test(`a masked password keeps the caller's ${autoComplete} policy without echoing it in a problem`, async () => {
    const password = 'private-test-value';
    const screen = await render(
      <PasswordField
        label="Password"
        value={password}
        onChange={() => undefined}
        autoComplete={autoComplete}
        problem="Try another password."
      />
    );
    const input = screen.getByLabelText('Password');
    await expect.element(input).toHaveAttribute('type', 'password');
    await expect.element(input).toHaveAttribute('autocomplete', autoComplete);
    await expect.element(input).toHaveAccessibleDescription('Try another password.');
    expect(screen.container.textContent).not.toContain(password);
  });
}
