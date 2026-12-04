import {cloudGlyph, Icon} from '@typerionlabs/ui';

export function HistoryMarkerContents({label}: {readonly label: string}) {
  return <Icon glyph={cloudGlyph} size="xs" alignment="cap" label={label} />;
}
