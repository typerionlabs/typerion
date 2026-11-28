import type {Meta, StoryObj} from '@storybook/react-vite';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {useEffect, useRef} from 'react';
import {expect, userEvent, waitFor} from 'storybook/test';

import {createCellEditorView} from '#/cellEditorView.ts';
import {searchNoNodes} from '#/host.fixture.ts';
import {createNotebookLanguage} from '#/notebookLanguage.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const HOVER_READY_MS = 30_000;

const meta = {
  component: LanguageHoverExample,
  args: {hasDefinition: true},
  parameters: {controls: {disable: true}},
  play: async ({canvasElement}) => {
    const editor = await waitFor(async () => {
      const source = canvasElement.querySelector<HTMLElement>('.cm-content');
      await expect(source).not.toBeNull();
      return source!;
    });
    editor.focus();
    const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
    // A synthetic modifier keydown has no key code, so a second one would cancel CodeMirror's chord.
    await userEvent.keyboard(`{${modifier}>}ki{/${modifier}}`);
    await waitFor(() => expect(canvasElement.querySelector('.cm-typerion-docs')).not.toBeNull(), {
      timeout: HOVER_READY_MS
    });
  }
} satisfies Meta<typeof LanguageHoverExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithActions: Story = {};
export const WithoutActions: Story = {args: {hasDefinition: false}};

/*
 * Components.
 */

function LanguageHoverExample({hasDefinition}: {hasDefinition: boolean}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const source = hasDefinition
      ? '/** How fast, in metres a second. */\nexport const speed = 3;\nspeed * 2;'
      : 'Math.PI;';
    const parsed = readNotebookFile(`---\ntyperion: 1\n---\n\`\`\`ts {#example}\n${source}\n\`\`\``);
    if (parsed.notebook === undefined || host.current === null) {
      throw new Error('The hover example needs a valid notebook and editor host.');
    }
    const state = {notebook: parsed.notebook};
    const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
    const language = createNotebookLanguage(checker, searchNoNodes);
    const editor = createCellEditorView({
      parent: host.current,
      source,
      label: 'Symbol example',
      language: 'ts',
      keyBindings: [],
      onSourceChange: source => {
        state.notebook = {...state.notebook, cells: state.notebook.cells.map(cell => ({...cell, source}))};
      },
      onRun: () => undefined,
      languageService: language.forCell('example')
    });
    language.attach({
      readNotebook: () => state.notebook,
      readPackageHover: () => undefined,
      openPackage: () => undefined,
      readCellName: cellId => cellId,
      editCell: (_cellName, edits) => editor.applyEdits(edits),
      reveal: (_cellName, span) => editor.reveal(span, 'focus'),
      readSharedNames: () => undefined,
      askR: async () => undefined,
      prepareNodeNavigation: () => ({open: () => undefined, close: () => undefined})
    });
    editor.reveal(
      {
        from: source.lastIndexOf(hasDefinition ? 'speed' : 'PI'),
        to: source.lastIndexOf(hasDefinition ? 'speed' : 'PI')
      },
      'focus'
    );
    return () => {
      editor.destroy();
      checker.dispose();
    };
  }, [hasDefinition]);
  return (
    <main className={css({paddingBlockStart: 'page'})}>
      <div ref={host} />
    </main>
  );
}
