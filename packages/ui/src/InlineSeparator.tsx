import {Text} from 'react-aria-components';

import {inlineSeparator} from '#styled-system/recipes/index.js';

/** Equal space around a metadata dot, independent of inline whitespace collapsing. */
export function InlineSeparator() {
  return (
    <Text className={inlineSeparator()} data-inline-separator>
      {' · '}
    </Text>
  );
}
