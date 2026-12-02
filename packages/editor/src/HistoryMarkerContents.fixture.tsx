import {cloudGlyph, Icon} from '@typerionlabs/ui';

export function HistoryMarkerContents({label}: {readonly label: string}) {
  return <Icon glyph={cloudGlyph} size="xs" label={label} />;
}
