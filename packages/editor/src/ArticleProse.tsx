import {useProseSurface} from '#/TextProse.tsx';

/** Reader prose shows current drawing failures rather than stale images. */
export function ArticleProse(props: Parameters<typeof useProseSurface>[0]) {
  return useProseSurface(props, 'article');
}
