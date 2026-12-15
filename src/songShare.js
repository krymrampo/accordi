import { normalizeTranspose } from './savedPages.js';
import { SONG_NOTE_MAX_LENGTH } from './songPersonalization.js';

// The fingerprint ties occurrence-based chord edits to the exact sheet they came from.
export function sheetFingerprint(value) {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ value.charCodeAt(i);
  }
  return `${a >>> 0}-${b >>> 0}`;
}

export function createSongShareUrl(origin, path, revision, edits, note, transpose) {
  const data = { v: 1, r: sheetFingerprint(revision), e: edits || {}, n: note, t: transpose };
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = new URL(path, origin);
  url.hash = `brano=${encoded}`;
  return url.href;
}

export function readSongShare(hash) {
  try {
    const encoded = new URLSearchParams(hash.replace(/^#/, '')).get('brano');
    if (!encoded || encoded.length > 100000 || !/^[\w-]+$/.test(encoded)) return null;
    const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
    if (data.v !== 1 || typeof data.r !== 'string' || typeof data.n !== 'string' || data.n.length > SONG_NOTE_MAX_LENGTH || !data.e || Array.isArray(data.e) || typeof data.e !== 'object') return null;
    const edits = {};
    for (const [position, edit] of Object.entries(data.e)) {
      if (!/^\d+:\d+:\d+:\d+$/.test(position)) return null;
      if (edit !== null && !(typeof edit === 'string' && edit.length <= 80) && !(edit && typeof edit === 'object' && typeof edit.symbol === 'string' && edit.symbol.length <= 80 && typeof edit.annotation === 'string' && edit.annotation.length <= 240)) return null;
      edits[position] = edit;
    }
    return { fingerprint: data.r, edits, note: data.n, transpose: normalizeTranspose(data.t) };
  } catch { return null; }
}
