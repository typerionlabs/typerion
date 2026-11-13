import {QueryClient} from '@tanstack/react-query';
import {onTestFinished} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {LibraryPage} from '#/LibraryPage.tsx';
import type {LibraryPageArticle} from '#/LibraryPage.tsx';
import {readReaderBuild} from '#/schemas/readerBuild.ts';
import type {EditorHost, LibraryCopyTarget} from '#/types/host.ts';

/*
 * Constants.
 */

export const SANDBOX_ORIGIN = 'https://reader.example.test';
export const COPY_TEXT = `---
typerion: 1
title: Capture boundary article
summary: ''
---

\`\`\`ts {#answer}
export const answer = 42;
\`\`\`
`;
const ARTICLE: LibraryPageArticle = {
  kind: 'notebook',
  title: 'Capture boundary article',
  summary: '',
  text: COPY_TEXT,
  reading: readReaderBuild({version: 99}, '')
};

/*
 * Helpers.
 */

/** @sideEffect Renders the library article and each destination's real reactive route. */
export async function renderCopyPage(
  host: EditorHost,
  captureCopyTarget: (() => LibraryCopyTarget) | undefined,
  destinations: Readonly<Record<'first' | 'next', EditorHost>>
) {
  const queryClient = new QueryClient();
  onTestFinished(() => queryClient.clear());
  return render(
    <AppProvider host={host} queryClient={queryClient}>
      <LibraryPage article={ARTICLE} sandboxOrigin={SANDBOX_ORIGIN} captureCopyTarget={captureCopyTarget} />
      <Destination host={destinations.first} label="First destination" />
      <Destination host={destinations.next} label="Next destination" />
    </AppProvider>
  );
}

/** @sideEffect Chooses Edit a copy through the visible bar or its folded menu. */
export async function pressEditCopy(): Promise<void> {
  const direct = page.getByRole('button', {name: 'Edit a copy', exact: true});
  if (direct.query() !== null) {
    await userEvent.click(direct);
    return;
  }
  await userEvent.click(page.getByRole('button', {name: 'More actions', exact: true}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Edit a copy', exact: true}));
}

function Destination({host, label}: {host: EditorHost; label: string}) {
  return <output aria-label={label}>{host.usePathname()}</output>;
}
