import {createFileRoute} from '@tanstack/react-router';
import {DraftPage} from '@typerionlabs/editor';

/*
 * Constants.
 */

const EDITOR_PLACE_PREFIX = 'typerion:editor-place:browser:';

/*
 * Components.
 */

export const Route = createFileRoute('/_shell/drafts/$id/edit')({
  component: EditDraft
});

function EditDraft() {
  const {id} = Route.useParams();
  return <DraftPage id={id} editorPlaceKey={`${EDITOR_PLACE_PREFIX}${id}`} />;
}
