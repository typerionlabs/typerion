import type {Meta, StoryObj} from '@storybook/react-vite';
import {QueryClient} from '@tanstack/react-query';
import {Button, SidePanel} from '@typerionlabs/ui';
import {useState} from 'react';
import {expect, userEvent, waitFor, within} from 'storybook/test';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import type {DraftPanelProps} from '#/types/draftActions.ts';
import type {DraftIdentity, EditorHost} from '#/types/host.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** No sandbox serves here, so a run waits. The story shows the editor and its checks. */
const UNSERVED_SANDBOX = 'http://sandbox.localhost:1';

/** The first check loads the checker's WebAssembly, which takes a while. */
const CHECK_TIMEOUT_MS = 30_000;
const GRID_SOURCE =
  'name,kind,mass,rings,discovered\nSaturn,planet,95.16,yes,1610-07-01\nNeptune,planet,17.15,yes,1846-09-23\nCeres,dwarf,0.00015,no,1801-01-01';

const meta = {
  title: 'Editor/DraftPage',
  component: DraftPage,
  args: {id: SAMPLE_ID},
  parameters: {layout: 'fullscreen', controls: {disable: true}},
  render: args => <DraftStory id={args.id} />
} satisfies Meta<typeof DraftPage>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A two-cell notebook in its shell, once the real checker has answered. The sandbox is never served, so
 * the line then waits on the runtime in place of the count.
 */
export const Draft: Story = {
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('Loading the runtime…', {}, {timeout: CHECK_TIMEOUT_MS});
  }
};

export const HostExtensions: Story = {
  name: 'Host extensions',
  render: args => <DraftStory id={args.id} createHost={createExtendedHost} />
};

export const MissingDraft: Story = {
  name: 'Missing draft',
  args: {id: 'missing'},
  render: args => <DraftStory id={args.id} createHost={createExtendedHost} />
};
export const WithDataCell: Story = {
  name: 'With data cell',
  parameters: {layout: 'fullscreen'},
  render: () => <ConnectedGridStory />,
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await canvas.findByRole('grid', {name: 'Data of cell observations'});
    await userEvent.click(canvas.getByRole('button', {name: 'Actions for cell observations'}));
    const menu = await body.findByRole('menu');
    await expect(await body.findByRole('menuitem', {name: 'Import table…'})).not.toHaveAttribute(
      'aria-disabled',
      'true'
    );
    await expect(await body.findByRole('menuitem', {name: 'Export CSV'})).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(menu).not.toBeInTheDocument());
  }
};

/*
 * Components.
 */

function DraftStory({id, createHost}: {id: string; createHost?: () => EditorHost}) {
  const [queryClient] = useState(() => new QueryClient());
  const [host] = useState(() => createHost?.() ?? createMemoryHost({sandboxOrigin: UNSERVED_SANDBOX}));
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={id}>
        <DraftPage id={id} />
      </AppShell>
    </AppProvider>
  );
}
function ConnectedGridStory() {
  const [queryClient] = useState(() => new QueryClient());
  const [host] = useState(() =>
    createMemoryHost({
      sandboxOrigin: UNSERVED_SANDBOX,
      notebooks: {
        grid: `---\ntyperion: 1\ntitle: Editable observations\nsummary: ''\n---\n\n\`\`\`csv {#observations key=name set=kind}\n${GRID_SOURCE}\n\`\`\`\n`
      }
    })
  );
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId="grid">
        <DraftPage id="grid" />
      </AppShell>
    </AppProvider>
  );
}

function HostPanel({api, isOpen, onOpen, onClose}: DraftPanelProps) {
  return (
    <>
      {!isOpen && (
        <Button className={panelOpener} onPress={onOpen}>
          Open draft tools
        </Button>
      )}
      <SidePanel title="Draft tools" isOpen={isOpen} onClose={onClose}>
        <Button onPress={api.focusTitle}>Go to title</Button>
      </SidePanel>
    </>
  );
}

function OpeningNotice() {
  const [isDismissed, setIsDismissed] = useState(false);
  if (isDismissed) {
    return undefined;
  }
  return (
    <aside aria-label="Opening note">
      <p>Review the notebook before running it.</p>
      <Button onPress={() => setIsDismissed(true)}>Dismiss opening note</Button>
    </aside>
  );
}

function MissingDraftBody({notebookId}: DraftIdentity) {
  return (
    <>
      <h1>Notebook unavailable</h1>
      <p>The notebook named {notebookId} is not available here.</p>
    </>
  );
}

/*
 * Styles.
 */

const panelOpener = css({
  position: 'fixed',
  insetInlineEnd: 'row.gap',
  insetBlockEnd: 'row.gap'
});

/*
 * Helpers.
 */

/** @sideEffect Creates isolated draft and navigation state. */
function createExtendedHost(): EditorHost {
  const host = createMemoryHost({sandboxOrigin: UNSERVED_SANDBOX});
  return {
    ...host,
    store: {
      ...host.store,
      readCreationRefusal: () => 'This example keeps only its existing notebooks.'
    },
    onPageTitleChange: title => {
      document.title = `${title} · Draft tools`;
    },
    slots: {
      draftAction: api => ({id: 'focus-title', label: 'Focus title', onAction: api.focusTitle}),
      draftPanel: HostPanel,
      draftNotFound: MissingDraftBody,
      notebookMenuActions: (notebook, store, api) => [
        {
          id: 'check-saved',
          label: 'Check saved text',
          onAction: async () => {
            const saved = await store.readSaved(notebook.id);
            if (saved === undefined) {
              throw new Error('This notebook has no saved text.');
            }
            return `Saved text ready for ${notebook.title}`;
          }
        },
        ...(api === undefined
          ? []
          : [
              {
                id: 'restore-saved',
                label: 'Restore saved text',
                onAction: () => void api.replaceSaved(async saved => ({version: saved.version}))
              }
            ])
      ],
      draftNotice: OpeningNotice,
      notebookMenuNote: () => 'Kept in this example',
      settings: [
        {
          id: 'extra',
          label: 'Extra choices',
          render: ({onClose}) => <Button onPress={onClose}>Finish choices</Button>
        }
      ]
    }
  };
}
