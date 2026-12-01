import {Text} from 'react-aria-components';

import {statusDot} from '#styled-system/recipes/index.js';

/** A passive status mark. Its caller supplies the meaning, or leaves a decorative copy unnamed. */
export function StatusDot({
  tone,
  label
}: {
  readonly tone?: 'accent' | 'warning' | 'muted';
  readonly label?: string;
}) {
  return (
    <Text
      className={statusDot({tone})}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
    />
  );
}
