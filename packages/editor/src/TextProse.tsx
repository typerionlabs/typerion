import type {ComponentProps} from 'react';

import {ProseSurface} from '#/ProseSurface.tsx';

/** Editable prose preserves last-good formulas and diagrams while source changes. */
export function TextProse(props: Omit<ComponentProps<typeof ProseSurface>, 'mode' | 'parts'>) {
  return <ProseSurface {...props} mode="editing" />;
}
