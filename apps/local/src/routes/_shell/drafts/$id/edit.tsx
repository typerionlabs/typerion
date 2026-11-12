import {createFileRoute} from '@tanstack/react-router';
import {DraftPage} from '@typerionlabs/editor';

/*
 * Components.
 */

export const Route = createFileRoute('/_shell/drafts/$id/edit')({
  component: EditDraft
});

function EditDraft() {
  const {id} = Route.useParams();
  return <DraftPage id={id} />;
}
