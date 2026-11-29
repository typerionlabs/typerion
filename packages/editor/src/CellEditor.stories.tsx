import type {Meta, StoryObj} from '@storybook/react-vite';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import {useEffect, useRef, useState} from 'react';
import {expect, userEvent, waitFor} from 'storybook/test';

import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorView} from '#/cellEditorView.ts';
import {EditorKeyboardHint} from '#/EditorKeyboardHint.tsx';
import {IDLE_LINKS, FIXABLE_PROBLEM} from '#/fixableCell.fixture.tsx';
import {searchNoNodes} from '#/host.fixture.ts';
import {createNotebookLanguage} from '#/notebookLanguage.ts';
import {EditorStoryHost} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const SYMBOL_SOURCE = '/** How fast, in metres a second. */\nexport const speed = 3;\nspeed * 2;';
const meta: Meta<typeof CellEditor> = {
  title: 'Editor/CellEditor',
  component: CellEditor,
  parameters: {controls: {disable: true}},
  args: {cell: {name: 'example', language: 'ts', source: SYMBOL_SOURCE}, problems: []},
  render: args => (
    <EditorStoryHost>
      <EditorKeyboardHint />
      <EditorExample source={args.cell.source} problems={args.problems} />
    </EditorStoryHost>
  )
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Empty: Story = {args: {cell: {name: 'example', language: 'ts', source: ''}}};
export const Diagnostic: Story = {
  args: {
    cell: {name: 'example', language: 'ts', source: 'export const total = PLACES;'},
    problems: [FIXABLE_PROBLEM]
  }
};
export const DocumentationWithActions: Story = {name: 'Documentation with actions', play: openDocumentation};
export const DocumentationWithoutActions: Story = {
  name: 'Documentation without actions',
  args: {cell: {name: 'example', language: 'ts', source: 'Math.PI;'}},
  play: openDocumentation
};

/*
 * Components.
 */

function EditorExample({
  source,
  problems
}: {
  source: string;
  problems: Parameters<typeof CellEditor>[0]['problems'];
}) {
  const view = useRef<CellEditorView | undefined>(undefined);
  const [fixture] = useState(() => createLanguageFixture(source));
  useEffect(() => {
    fixture.language.attach({
      readNotebook: fixture.readNotebook,
      readPackageHover: () => undefined,
      openPackage: () => undefined,
      readCellName: cellId => cellId,
      editCell: (_cellName, edits) => view.current?.applyEdits(edits),
      reveal: (_cellName, span) => view.current?.reveal(span, 'focus'),
      readSharedNames: () => undefined,
      askR: async () => undefined,
      prepareNodeNavigation: () => ({open: () => undefined, close: () => undefined})
    });
    return () => fixture.checker.dispose();
  }, [fixture]);
  return (
    <CellEditor
      cell={{name: 'example', language: 'ts', source}}
      readSource={() => fixture.readNotebook().cells[0]!.source}
      problems={problems}
      checkedSource={source}
      links={{
        ...IDLE_LINKS,
        languageService: fixture.language.forCell('example'),
        onSourceChange: fixture.writeSource,
        onViewChange: editor => {
          view.current = editor;
          const offset = source.lastIndexOf(source.includes('speed') ? 'speed' : 'PI');
          if (editor !== undefined && offset >= 0) {
            editor.reveal({from: offset, to: offset}, 'select');
          }
        }
      }}
    />
  );
}

/*
 * Helpers.
 */

/** @sideEffect Focuses the source and opens its symbol documentation. */
async function openDocumentation({canvasElement}: {canvasElement: HTMLElement}) {
  const editor = await waitFor(async () => {
    const content = canvasElement.querySelector<HTMLElement>('.cm-content');
    await expect(content).not.toBeNull();
    return content!;
  });
  editor.focus();
  const modifier = /Mac/.test(navigator.platform) ? 'Meta' : 'Control';
  // A synthetic modifier keydown has no key code, so a second one would cancel CodeMirror's chord.
  await userEvent.keyboard('{' + modifier + '>}ki{/' + modifier + '}');
  await waitFor(() => expect(canvasElement.querySelector('.cm-typerion-docs')).not.toBeNull(), {
    timeout: 30_000
  });
}

/** @sideEffect Creates a checker whose notebook follows edits in this story alone. */
function createLanguageFixture(source: string) {
  const parsed = readNotebookFile(`---\ntyperion: 1\n---\n\`\`\`ts {#example}\n${source}\n\`\`\``);
  if (parsed.notebook === undefined) {
    throw new Error('The editor story needs a valid notebook.');
  }
  const state = {notebook: parsed.notebook};
  const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
  return {
    checker,
    language: createNotebookLanguage(checker, searchNoNodes),
    readNotebook: () => state.notebook,
    writeSource: (next: string) => {
      state.notebook = {
        ...state.notebook,
        cells: state.notebook.cells.map(cell => ({...cell, source: next}))
      };
    }
  };
}
