import type {RunLoading} from '@typerionlabs/runtime/schemas';
import {announce} from '@typerionlabs/ui';
import {useEffect, useRef} from 'react';

import {describeRunLoading} from '#/runLoading.ts';

/** @sideEffect Announces engine-phase and package-name changes through the shared polite region. */
export function RunLoadingDescription({cellName, loading}: {cellName: string; loading: RunLoading}) {
  const speech = describeRunLoading(loading, 'speech');
  const identity = readLoadingIdentity(loading);
  const heard = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (speech !== undefined && identity !== heard.current) {
      announce(`Cell ${cellName}. ${speech}`);
    }
    heard.current = identity;
  }, [cellName, identity, speech]);
  return describeRunLoading(loading, 'description');
}

function readLoadingIdentity(loading: RunLoading): string | undefined {
  if (loading.phase === 'executing') {
    return undefined;
  }
  if ('language' in loading) {
    return `${loading.language}:${loading.phase}`;
  }
  return JSON.stringify('names' in loading ? loading.names : [loading.name]);
}
