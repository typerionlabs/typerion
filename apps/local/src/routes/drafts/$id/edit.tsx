import {createFileRoute} from '@tanstack/react-router';
import {DraftPage} from '@typerionlabs/editor';
import {AppShell} from '@typerionlabs/editor/app';

/*
 * Components.
 */

export const Route = createFileRoute('/drafts/$id/edit')({
  component: EditDraft
});

function EditDraft() {
  const {id} = Route.useParams();
  return (
    <AppShell currentId={id}>
      <DraftPage id={id} />
    </AppShell>
  );
}
