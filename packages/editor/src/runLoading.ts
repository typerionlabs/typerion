import type {RunLoading} from '@typerionlabs/runtime/schemas';

type LoadingForm = 'visible' | 'description' | 'speech';

const MAX_VISIBLE_PACKAGES = 2;
const ACTIONS = {
  'engine-download': 'Downloading',
  'engine-start': 'Starting',
  'wheel-download': 'Downloading',
  'wheel-install': 'Installing',
  'archive-download': 'Downloading',
  'archive-install': 'Installing'
} as const;

/** Visible batches stay short. Descriptions retain every requested name. Speech omits counters. */
export function describeRunLoading(
  loading: RunLoading | undefined,
  form: 'visible' | 'description' | 'speech'
): string | undefined {
  if (loading === undefined || loading.phase === 'executing') {
    return undefined;
  }
  if ('names' in loading) {
    return describePackageBatch(loading.names, form);
  }
  const action = ACTIONS[loading.phase];
  if ('language' in loading) {
    return `${action} ${loading.language}…`;
  }
  return `${action} ${loading.name}${describeLoadingCount(loading, form)}…`;
}

function describePackageBatch(names: readonly string[], form: LoadingForm): string {
  if (form !== 'visible' || names.length <= MAX_VISIBLE_PACKAGES) {
    return `Loading ${names.join(', ')}…`;
  }
  return `Loading ${names[0]}, ${names[1]} (+${names.length - MAX_VISIBLE_PACKAGES})…`;
}

function describeLoadingCount(
  loading: Extract<RunLoading, {readonly name: string}>,
  form: LoadingForm
): string {
  if (form === 'speech') {
    return '';
  }
  if ('installed' in loading) {
    return loading.installed === 0 ? '' : ` (${loading.installed} installed)`;
  }
  const completed = loading.phase === 'wheel-download' ? 'downloaded' : 'installed';
  return ` (${loading.completed} of ${loading.total} ${completed})`;
}
