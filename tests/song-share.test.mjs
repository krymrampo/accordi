import test from 'node:test';
import assert from 'node:assert/strict';
import { createSongShareUrl, readSongShare, sheetFingerprint } from '../src/songShare.js';

test('shared links preserve chord edits, annotations, notes and transposition', () => {
  const revision = 'sheet version';
  const edits = { '0:1:2:3': { symbol: 'FA7+', annotation: '×2' }, '0:1:2:4': null };
  const link = createSongShareUrl('https://example.com', '/accordi/song', revision, edits, 'Ritornello 🎵', -2);
  const parsed = readSongShare(new URL(link).hash);
  assert.deepEqual(parsed, { fingerprint: sheetFingerprint(revision), edits, note: 'Ritornello 🎵', transpose: -2 });
  assert.notEqual(parsed.fingerprint, sheetFingerprint('different sheet'));
});

test('invalid and malformed share payloads are rejected', () => {
  assert.equal(readSongShare('#brano=not-valid'), null);
  assert.equal(readSongShare('#brano=' + 'a'.repeat(100001)), null);
  const encoded = Buffer.from(JSON.stringify({ v: 1, r: 'x', n: '', e: { '__proto__:0': 'DO' } })).toString('base64url');
  assert.equal(readSongShare(`#brano=${encoded}`), null);
});
