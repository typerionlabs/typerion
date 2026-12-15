import {createFileRoute} from '@tanstack/react-router';
import {DraftPage} from '@typerionlabs/editor';
import {useEffect} from 'react';

/*
 * Constants.
 */

const EDITOR_PLACE_PREFIX = 'typerion:editor-place:folder:';

/*
 * Components.
 */

/**
 * A notebook in the folder the command serves, at its file's path inside it. When the file is renamed,
 * the address follows it, and the editor stays open on the path it opened.
 */
export const Route = createFileRoute('/_shell/files/$')({
  component: EditFile
});

function EditFile() {
  const {_splat: id = ''} = Route.useParams();
  const {stores, host} = Route.useRouteContext();
  const store = stores.folder;
  useEffect(() => {
    const follow = (): void => {
      const current = store.readCurrentId(id);
      if (current !== id) {
        host.navigate(host.paths.edit(current), {replace: true, scroll: 'preserve'});
      }
    };
    follow();
    return store.subscribeMoves(follow);
  }, [store, host, id]);
  const session = store.readSession(id);
  return (
    <DraftPage
      key={session.key}
      id={session.id}
      store={store}
      editorPlaceKey={`${EDITOR_PLACE_PREFIX}${id}`}
    />
  );
}
