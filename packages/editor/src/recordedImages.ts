import {escapeHtml} from '@typerionlabs/format/text-html';
import type {RecordedViewSnapshot} from '@typerionlabs/runtime/recording';

/** Keeps the original source and alt text, reserving its decoded orientation before it loads. */
export function sizeRecordedImages(html: string, images: RecordedViewSnapshot['images']): string {
  if (images === undefined || images.length === 0) {
    return html;
  }
  const bySource = new Map(images.map(image => [escapeHtml(image.src), image]));
  return html.replace(/<img\b[^>]*>/g, tag => {
    const src = /\bsrc="([^"]*)"/.exec(tag)?.[1];
    const image = src === undefined ? undefined : bySource.get(src);
    if (image === undefined) {
      return tag;
    }
    const dimensions = ` width="${image.width}" height="${image.height}" style="aspect-ratio:${image.width}/${image.height};object-fit:contain;height:auto;max-width:100%"`;
    return tag.replace(/\s+(?:width|height|style)="[^"]*"/g, '').replace(/\s*\/?>(?=$)/, `${dimensions}>`);
  });
}
