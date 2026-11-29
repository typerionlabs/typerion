import {ProseSurface} from '#/TextProse.tsx';
import type {TextProse} from '#/TextProse.tsx';

/** Reader prose shows current drawing failures rather than stale images. */
export function ArticleProse(props: Parameters<typeof TextProse>[0]) {
  return <ProseSurface {...props} mode="article" />;
}
