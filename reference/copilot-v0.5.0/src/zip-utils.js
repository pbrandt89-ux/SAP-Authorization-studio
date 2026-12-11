const decoder = new TextDecoder('utf-8');

function u16(view, offset) { return view.getUint16(offset, true); }
function u32(view, offset) { return view.getUint32(offset, true); }

async function inflate(bytes, mode = 'deflate-raw') {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(mode));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function unzipEntries(arrayBuffer, wanted = null) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (u32(view, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Archive XLSX invalide : répertoire ZIP introuvable.');

  const totalEntries = u16(view, eocd + 10);
  let cursor = u32(view, eocd + 16);
  const entries = new Map();
  for (let i = 0; i < totalEntries; i++) {
    if (u32(view, cursor) !== 0x02014b50) throw new Error('Archive XLSX invalide : entrée ZIP corrompue.');
    const method = u16(view, cursor + 10);
    const compressedSize = u32(view, cursor + 20);
    const fileNameLength = u16(view, cursor + 28);
    const extraLength = u16(view, cursor + 30);
    const commentLength = u16(view, cursor + 32);
    const localOffset = u32(view, cursor + 42);
    const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + fileNameLength));

    if (!wanted || wanted.has(name)) {
      if (u32(view, localOffset) !== 0x04034b50) throw new Error(`Entrée ZIP invalide : ${name}`);
      const localNameLength = u16(view, localOffset + 26);
      const localExtraLength = u16(view, localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const packed = bytes.slice(dataStart, dataStart + compressedSize);
      let data;
      if (method === 0) data = packed;
      else if (method === 8) data = await inflate(packed, 'deflate-raw');
      else throw new Error(`Compression ZIP non prise en charge (${method}) pour ${name}`);
      entries.set(name, data);
    }
    cursor += 46 + fileNameLength + extraLength + commentLength;
  }
  return entries;
}

export function decodeUtf8(bytes) { return decoder.decode(bytes); }
