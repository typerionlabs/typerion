import {createFileRoute} from '@tanstack/react-router';
import {DraftPage} from '@typerionlabs/editor';

/*
 * Constants.
 */

const EDITOR_PLACE_PREFIX = 'typerion:editor-place:folder:';

/*
 * Components.
 */

/** A notebook in the folder the command serves, at its file's path inside it. */
export const Route = createFileRoute('/_shell/files/$')({
  component: EditFile
});

function EditFile() {
  const {_splat: id = ''} = Route.useParams();
  const {stores} = Route.useRouteContext();
  return <DraftPage id={id} store={stores.folder} editorPlaceKey={`${EDITOR_PLACE_PREFIX}${id}`} />;
}
