import type {ReactNode} from 'react';

import {controlHead} from '#styled-system/recipes/index.js';

/*
 * Components.
 */

/**
 * The row above an author control's field: its name, drawn in `controlHead().name`, and at the row's
 * end what the control shows of its value and its Reset. Every author control has one, so a name sits
 * in one place and one face, and controls side by side start their fields on one line.
 */
export function ControlHead({name, end}: {name: ReactNode; end?: ReactNode}) {
  const classes = controlHead();
  return (
    <div className={classes.root}>
      {name}
      {end !== undefined && <div className={classes.end}>{end}</div>}
    </div>
  );
}
