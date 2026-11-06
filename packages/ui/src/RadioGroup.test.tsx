import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Radio, RadioGroup} from '#/RadioGroup.tsx';

/*
 * Constants.
 */

const PLANETS = ['Mercury', 'Venus', 'Earth'] as const;

/*
 * Tests.
 */

test("radios in a table's rows are one group: Tab reaches the first with none picked, and the arrows pick", async () => {
  const screen = await render(<PlanetTable />);

  await expect.element(screen.getByRole('radio', {name: 'Pick Venus'})).not.toBeChecked();
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('radio', {name: 'Pick Mercury'})).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');

  await expect.element(screen.getByRole('radio', {name: 'Pick Venus'})).toBeChecked();
  await expect.element(screen.getByText('Picked Venus')).toBeInTheDocument();
});

/*
 * Helpers.
 */

/** A table of one pick, each row's radio named by its row, as a table's pick column draws them. */
function PlanetTable() {
  const [picked, setPicked] = useState<string | undefined>(undefined);
  return (
    <RadioGroup label="Planet" value={picked} onChange={setPicked} isLabelHidden>
      <table>
        <tbody>
          {PLANETS.map(planet => (
            <tr key={planet}>
              <td>
                <Radio value={planet} isLabelHidden>
                  {`Pick ${planet}`}
                </Radio>
              </td>
              <td>{planet}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{picked === undefined ? 'Nothing picked' : `Picked ${picked}`}</p>
    </RadioGroup>
  );
}
