import { parseChord, transposeChord } from "./music.js";

export const SONG_NOTE_MAX_LENGTH = 240;
export const EMPTY_PERSONALIZATION = { note: "", revisions: {} };

const COMMON_ROOTS = ["DO", "DO#", "RE", "MIb", "MI", "FA", "FA#", "SOL", "LAb", "LA", "SIb", "SI"];
const COMMON_CHORDS = ["", "m", "7", "7+"].flatMap((quality) => COMMON_ROOTS.map((root) => `${root}${quality}`));
const CHORD_COLLATOR = new Intl.Collator("it", { numeric: true });

export function songPersonalizationKey(path) {
  return `accordi-clean:song-personalization-v1:${path}`;
}

export function readSongPersonalization(storage, path) {
  const raw = storage.getItem(songPersonalizationKey(path));
  if (!raw) return EMPTY_PERSONALIZATION;
  try {
    const saved = JSON.parse(raw);
    return {
      note: typeof saved?.note === "string" ? saved.note.slice(0, SONG_NOTE_MAX_LENGTH) : "",
      revisions: saved?.revisions && !Array.isArray(saved.revisions) && typeof saved.revisions === "object"
        ? saved.revisions
        : {},
    };
  } catch {
    return EMPTY_PERSONALIZATION;
  }
}

export function writeSongPersonalization(storage, path, value) {
  storage.setItem(songPersonalizationKey(path), JSON.stringify(value));
}

export function musicRevision(song) {
  return JSON.stringify(song.musicBlocks.map((block) => block.sections.map((section) => [
    section.key,
    section.rows.map((row) => {
      if (row.kind === "pair") return [row.kind, row.chordLine];
      if (row.kind === "chords") return [row.kind, row.text];
      return null;
    }),
  ])));
}

export function chordPosition(block, section, row, slot) {
  return `${block}:${section}:${row}:${slot}`;
}

export function originalChordAt(song, position) {
  const [block, section, row, slot] = position.split(":").map(Number);
  const sourceRow = song.musicBlocks[block].sections[section].rows[row];
  return (sourceRow.segments ?? sourceRow.tokens)[slot].chord;
}

export function updateChordEdit(value, revision, position, replacement) {
  const edits = { ...value.revisions[revision] };
  if (replacement === undefined) delete edits[position];
  else edits[position] = replacement;

  const revisions = { ...value.revisions };
  if (Object.keys(edits).length) revisions[revision] = edits;
  else delete revisions[revision];
  return { ...value, revisions };
}

function outerChordEnding(chord) {
  const openCount = chord.quality.split("(").length - chord.quality.split(")").length;
  const closingCount = chord.trailing.match(/^\)+/)?.[0].length ?? 0;
  return chord.trailing.slice(Math.min(Math.max(openCount, 0), closingCount));
}

export function chordSymbol(chord) {
  const ending = outerChordEnding(chord);
  return chord.original.slice(chord.leading.length, chord.original.length - ending.length);
}

export function chordWithEdit(chord, symbol, annotation) {
  if (typeof symbol !== "string") return null;
  const replacement = parseChord(`${chord.leading}${symbol}${outerChordEnding(chord)}`);
  return replacement && (typeof annotation === "string" && annotation
    ? { ...replacement, annotation }
    : replacement);
}

export function sameChordEdit(first, second) {
  if (first === second) return true;
  return Boolean(first && second && typeof first === "object" && typeof second === "object"
    && first.symbol === second.symbol && first.annotation === second.annotation);
}

export function chordOptions(song, transpose, key, currentSymbol) {
  const songChords = new Set();
  for (const block of song.musicBlocks) {
    for (const section of block.sections) {
      for (const row of section.rows) {
        for (const { chord } of row.segments ?? row.tokens ?? []) {
          if (chord) songChords.add(chordSymbol(chord));
        }
      }
    }
  }

  const options = new Map();
  for (const value of [currentSymbol, ...songChords, ...COMMON_CHORDS]) {
    const chord = parseChord(value);
    if (!chord) continue;
    const label = transposeChord(chord, transpose, key);
    if (!options.has(label)) options.set(label, { value, label });
  }
  return [...options.values()].sort((first, second) => CHORD_COLLATOR.compare(first.label, second.label));
}

function editRow(row, edits, block, section, rowIndex) {
  const slots = row.segments ?? row.tokens;
  if (!slots) return row;

  let changed = false;
  const edited = slots.map((slot, index) => {
    const position = chordPosition(block, section, rowIndex, index);
    if (!slot.chord || !Object.hasOwn(edits, position)) return slot;
    const edit = edits[position];
    const chord = edit === null
      ? null
      : chordWithEdit(slot.chord, typeof edit === "string" ? edit : edit?.symbol, edit?.annotation);
    if (edit !== null && !chord) return slot;
    changed = true;
    return { ...slot, chord };
  });

  if (!changed) return row;
  if (row.kind === "pair") return { ...row, segments: edited };
  return {
    ...row,
    tokens: edited.map((token, index) => ({ ...token, slotIndex: index })).filter(({ chord }) => chord),
  };
}

export function applyChordEdits(song, edits) {
  if (!edits) return song;
  const musicBlocks = song.musicBlocks.map((block, blockIndex) => ({
    ...block,
    sections: block.sections.map((section, sectionIndex) => ({
      ...section,
      rows: section.rows.map((row, rowIndex) => editRow(row, edits, blockIndex, sectionIndex, rowIndex)),
    })),
  }));
  return { ...song, musicBlocks };
}
