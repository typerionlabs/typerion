import {checkGlyph, Icon} from '@typerionlabs/ui';

export function HistoryMarkerContents({label}: {readonly label: string}) {
  return <Icon glyph={checkGlyph} size="xs" label={label} />;
}
