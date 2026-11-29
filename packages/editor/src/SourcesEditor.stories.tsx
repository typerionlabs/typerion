import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, userEvent, waitFor, within} from 'storybook/test';

import type {CellEditorView} from '#/cellEditorView.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {SourcesEditor} from '#/SourcesEditor.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const SOURCE = [
  '@article{observations,',
  '  author = {Example, Milo and {Open Observations Group}},',
  '  title = {A measured result},',
  '  year = 2026,',
  '  doi = {10.1000/example},',
  '  licence = {CC BY 4.0}',
  '}'
].join('\n');

const PROBLEMS: readonly CellProblem[] = [
  {
    from: SOURCE.indexOf('observations'),
    to: SOURCE.indexOf('observations') + 'observations'.length,
    line: 1,
    column: SOURCE.indexOf('observations') + 1,
    severity: 'warning',
    message: 'This source is not cited.',
    code: undefined,
    isTypeError: false
  }
];

const meta: Meta<typeof SourcesEditor> = {
  title: 'Editor/SourcesEditor',
  component: SourcesEditor,
  args: {problems: []},
  render: args => <SourcesExample problems={args.problems ?? []} />,
  parameters: {controls: {disable: true}}
};

export default meta;

type Story = StoryObj<typeof meta>;

export const BibtexSources: Story = {
  name: 'BibTeX sources',
  play: async ({canvasElement}) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Editor ready');
    const editor = canvas.getByRole('textbox', {name: /sources/i});
    await userEvent.click(editor);
    await waitFor(() => expect(editor).toHaveFocus());
  }
};

export const UncitedSource: Story = {name: 'Uncited source', args: {problems: PROBLEMS}};

/*
 * Components.
 */

function SourcesExample({problems}: {problems: readonly CellProblem[]}) {
  const [store] = useState(createEditorStore);
  const [source, setSource] = useState(SOURCE);
  const [runs, setRuns] = useState(0);
  const [view, setView] = useState<CellEditorView | undefined>(undefined);
  return (
    <Provider store={store}>
      <main>
        <h1>Notebook sources</h1>
        <SourcesEditor
          source={source}
          readSource={() => source}
          problems={problems}
          checkedSource={SOURCE}
          onSourceChange={setSource}
          onRun={() => setRuns(count => count + 1)}
          onViewChange={setView}
        />
        <p role="status">Run all requested: {runs}</p>
        <p>{view === undefined ? 'Loading editor…' : 'Editor ready'}</p>
      </main>
    </Provider>
  );
}
