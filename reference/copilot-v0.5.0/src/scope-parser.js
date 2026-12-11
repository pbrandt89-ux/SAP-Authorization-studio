const latin = new TextDecoder('windows-1252');

function findAscii(bytes, text, from = 0) {
  const pattern = [...text].map(c => c.charCodeAt(0));
  outer: for (let i = from; i <= bytes.length - pattern.length; i++) {
    for (let j = 0; j < pattern.length; j++) if (bytes[i + j] !== pattern[j]) continue outer;
    return i;
  }
  return -1;
}

async function inflatePdfStream(bytes) {
  for (const mode of ['deflate', 'deflate-raw']) {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(mode));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (_) { /* try next mode */ }
  }
  return null;
}

function decodePdfLiteral(value) {
  const out = [];
  for (let i = 0; i < value.length; i++) {
    if (value[i] !== '\\') { out.push(value.charCodeAt(i) & 255); continue; }
    i++;
    const char = value[i];
    const escapes = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
    if (char in escapes) out.push(escapes[char]);
    else if (/[0-7]/.test(char)) {
      let octal = char;
      for (let j = 0; j < 2 && /[0-7]/.test(value[i + 1]); j++) octal += value[++i];
      out.push(parseInt(octal, 8));
    } else if (char !== '\n' && char !== '\r') out.push(char.charCodeAt(0) & 255);
  }
  return latin.decode(new Uint8Array(out));
}

function textFromContent(content) {
  const lines = [];
  for (const tj of content.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
    const parts = [];
    for (const hex of tj[1].matchAll(/<([0-9a-f\s]+)>/gi)) {
      const clean = hex[1].replace(/\s/g, '');
      const bytes = new Uint8Array(clean.length / 2);
      for (let i = 0; i < clean.length; i += 2) bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16);
      parts.push(latin.decode(bytes));
    }
    for (const literal of tj[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)) parts.push(decodePdfLiteral(literal[1]));
    if (parts.length) lines.push(parts.join(''));
  }
  for (const literal of content.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) lines.push(decodePdfLiteral(literal[1]));
  return lines;
}

function scopeItemsFromLines(lines) {
  const items = new Map();
  for (const raw of lines) {
    const line = raw.replace(/^•\s*/, '').replace(/\s+/g, ' ').trim();
    const match = line.match(/^(.*?)\s*\(([A-Z0-9]{3})\)\s*$/);
    if (match) items.set(match[2], { id: match[2], name: match[1].trim(), sourceText: line });
  }
  return [...items.values()];
}

export async function parseScopeFile(file, onProgress = () => {}) {
  const name = file.name || 'Project scope';
  const lower = name.toLowerCase();
  const buffer = await file.arrayBuffer();
  onProgress(15, 'Lecture du scoping');
  let items = [];

  if (lower.endsWith('.pdf')) {
    const bytes = new Uint8Array(buffer);
    const lines = [];
    let cursor = 0;
    while (true) {
      const marker = findAscii(bytes, 'stream', cursor);
      if (marker < 0) break;
      let start = marker + 6;
      if (bytes[start] === 13 && bytes[start + 1] === 10) start += 2;
      else if (bytes[start] === 10 || bytes[start] === 13) start += 1;
      const end = findAscii(bytes, 'endstream', start);
      if (end < 0) break;
      let packedEnd = end;
      while (packedEnd > start && (bytes[packedEnd - 1] === 10 || bytes[packedEnd - 1] === 13)) packedEnd--;
      const dictionary = latin.decode(bytes.slice(Math.max(0, marker - 300), marker));
      if (/FlateDecode/.test(dictionary)) {
        const inflated = await inflatePdfStream(bytes.slice(start, packedEnd));
        if (inflated) lines.push(...textFromContent(latin.decode(inflated)));
      } else {
        lines.push(...textFromContent(latin.decode(bytes.slice(start, packedEnd))));
      }
      cursor = end + 9;
    }
    items = scopeItemsFromLines(lines);
  } else {
    const text = new TextDecoder('utf-8').decode(buffer);
    if (lower.endsWith('.json')) {
      const data = JSON.parse(text);
      const list = Array.isArray(data) ? data : data.scopeItems || [];
      items = list.map(x => typeof x === 'string' ? ({ id: x.match(/([A-Z0-9]{3})/)?.[1] || x, name: x }) : ({ id: x.id || x.code, name: x.name || x.label || x.id }));
    } else {
      items = scopeItemsFromLines(text.split(/\r?\n/));
      if (!items.length) {
        for (const line of text.split(/\r?\n/)) {
          const [id, nameValue] = line.split(/[;,\t]/).map(v => v?.trim());
          if (/^[A-Z0-9]{3}$/.test(id || '')) items.push({ id, name: nameValue || id });
        }
      }
    }
  }

  const unique = [...new Map(items.filter(x => x.id).map(x => [x.id.toUpperCase(), { ...x, id: x.id.toUpperCase() }])).values()];
  if (!unique.length) throw new Error('Aucun identifiant de Scope Item n’a été détecté. Utilisez le PDF SAP Selected Scope ou un CSV code;libellé.');
  onProgress(100, `${unique.length} Scope Items détectés`);
  return { fileName: name, importedAt: new Date().toISOString(), items: unique, ids: new Set(unique.map(x => x.id)), count: unique.length };
}
