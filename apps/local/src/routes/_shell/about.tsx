import {createFileRoute} from '@tanstack/react-router';
import {ArticleReading, PageFrame, useApp} from '@typerionlabs/editor/app';

import {css} from '#styled-system/css/index.js';

export const Route = createFileRoute('/_shell/about')({
  loader: async () => {
    // A static import preloads the RPC client even when SSR already supplied the notebook.
    const {readAboutPage} = await import('#/about/aboutRpc.ts');
    return readAboutPage();
  },
  head: () => ({meta: [{title: 'About · Typerion'}]}),
  component: About
});

function About() {
  const source = Route.useLoaderData();
  const {host} = useApp();
  return (
    <PageFrame title={source.page.title}>
      <div className={column}>
        <ArticleReading
          reading={{kind: 'read', source}}
          sandboxOrigin={host.sandboxOrigin('about', host.store)}
        />
      </div>
    </PageFrame>
  );
}

const column = css({
  maxWidth: 'readableColumn',
  width: 'fill',
  minWidth: 'none',
  marginInline: 'auto',
  '& h1': {
    marginInline: 'calc({spacing.output} + {borderWidths.control})',
    _moreContrast: {marginInline: 'calc({spacing.output} + {borderWidths.control.more})'}
  }
});
