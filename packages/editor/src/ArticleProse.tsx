import type {ComponentProps} from 'react';

import {ProseSurface} from '#/ProseSurface.tsx';

/** Reader prose shows current drawing failures rather than stale images. */
export function ArticleProse(props: Omit<ComponentProps<typeof ProseSurface>, 'mode' | 'parts'>) {
  return <ProseSurface {...props} mode="article" />;
}
