import { limits } from '../limits';

type Size = [width: number, height: number];

function jpegSize(view: DataView): Size | undefined {
  let offset = 2;
  while (offset + 4 <= view.byteLength && view.getUint8(offset++) === 0xff) {
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset + 2 >= view.byteLength) break;
    const marker = view.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) break;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > view.byteLength) break;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
      return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
    }
    offset += length;
  }
}

function avifSize(view: DataView, fourCC: (offset: number) => string): Size | undefined {
  let width = 0;
  let height = 0;
  function readBoxes(start: number, end: number, parent: string) {
    for (let offset = start; offset + 8 <= end;) {
      const length = view.getUint32(offset);
      if (length < 8) break;
      const kind = fourCC(offset + 4);
      const next = offset + length;
      if (parent === 'file' && kind === 'meta') {
        readBoxes(offset + 12, Math.min(next, end), kind);
      } else if ((parent === 'meta' && kind === 'iprp') || (parent === 'iprp' && kind === 'ipco')) {
        readBoxes(offset + 8, Math.min(next, end), kind);
      } else if (parent === 'ipco' && kind === 'ispe' && length >= 20 && offset + 20 <= end) {
        width = Math.max(width, view.getUint32(offset + 12));
        height = Math.max(height, view.getUint32(offset + 16));
      }
      offset = next;
    }
  }
  readBoxes(0, view.byteLength, 'file');
  if (width && height) return [width, height];
}

export async function readImageHeader(file: Blob): Promise<Size | undefined> {
  const bytes = new Uint8Array(await file.slice(0, limits.headerBytes).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const fourCC = (offset: number) =>
    String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);

  if (bytes.length < 10) return;
  if (view.getUint16(0) === 0xffd8) return jpegSize(view);
  if (fourCC(0) === 'GIF8') return [view.getUint16(6, true), view.getUint16(8, true)];
  if (bytes.length < 30) return;
  if (view.getUint32(0) === 0x89504e47 && fourCC(12) === 'IHDR') {
    return [view.getUint32(16), view.getUint32(20)];
  }
  if (view.getUint16(0) === 0x424d && view.getUint32(14, true) >= 40) {
    return [view.getInt32(18, true), Math.abs(view.getInt32(22, true))];
  }
  if (fourCC(4) === 'ftyp' && ['avif', 'avis', 'mif1'].includes(fourCC(8))) {
    return avifSize(view, fourCC);
  }
  if (fourCC(0) === 'RIFF' && fourCC(8) === 'WEBP') {
    switch (fourCC(12)) {
      case 'VP8X':
        return [
          1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
          1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
        ];
      case 'VP8L': {
        if (bytes[20] !== 0x2f) return;
        const bits = view.getUint32(21, true);
        return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
      }
      case 'VP8 ':
        if (bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
          return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
        }
    }
  }
}
