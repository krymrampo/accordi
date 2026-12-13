import { transposeSong } from "./music.js";

const PAGE_SIZE = { width: 595.28, height: 841.89 };
const MARGINS = { top: 44, right: 44, bottom: 44, left: 44 };
const HEADER_HEIGHT = 62;
const FOOTER_HEIGHT = 16;
const DEFAULT_MAX_COLUMNS = 82;

function transposeLabel(delta) {
  return delta > 0 ? `+${delta}` : String(delta);
}

function slug(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("it")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function buildPdfFileName(song, delta) {
  const identity = [slug(song.artist), slug(song.title)].filter(Boolean).join("-") || "accordi";
  return `${identity}-trasposizione-${transposeLabel(delta)}.pdf`;
}

function splitHard(value, maxColumns) {
  if (!value) return [""];
  const characters = Array.from(value);
  const chunks = [];
  for (let start = 0; start < characters.length; start += maxColumns) {
    chunks.push(characters.slice(start, start + maxColumns).join(""));
  }
  return chunks;
}

function wrapText(value, maxColumns) {
  if (value.length <= maxColumns) return [value];
  const words = value.trim().split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (word.length > maxColumns) {
      if (current) lines.push(current);
      const chunks = splitHard(word, maxColumns);
      lines.push(...chunks.slice(0, -1));
      current = chunks.at(-1);
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxColumns) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function wrapChordLabel(value, maxColumns) {
  const characters = Array.from(value);
  const lines = [];
  let start = 0;
  while (start + maxColumns < characters.length) {
    let end = start + maxColumns;
    if (characters[end] !== " ") {
      const lastSpace = characters.slice(start, end).lastIndexOf(" ");
      if (lastSpace > 0) end = start + lastSpace;
    }
    lines.push(characters.slice(start, end).join(""));
    start = end;
    while (characters[start] === " ") start += 1;
  }
  lines.push(characters.slice(start).join(""));
  return lines;
}

function splitPairSegment(segment, maxColumns) {
  const chord = segment.chord?.display || "";
  const gap = chord && maxColumns > 1 ? 1 : 0;
  const firstLineColumns = maxColumns - gap;
  const chordLines = wrapChordLabel(chord, firstLineColumns);
  const lastChordLine = chordLines.pop();
  const lyric = Array.from(segment.text);
  const firstText = lyric.slice(0, firstLineColumns).join("");
  const width = Math.max(Array.from(lastChordLine).length, Array.from(firstText).length, 1) + gap;
  const segments = [{ chord: lastChordLine, text: firstText, width }];
  if (lyric.length > firstLineColumns) {
    for (const text of splitHard(lyric.slice(firstLineColumns).join(""), maxColumns)) {
      segments.push({ chord: "", text, width: Array.from(text).length });
    }
  }
  return { chordLines, segments };
}

function wrapPair(row, maxColumns) {
  const lines = [];
  let current = [];
  let used = 0;
  function flush() {
    if (current.length) lines.push({ kind: "pair", height: 24, segments: current });
    current = [];
    used = 0;
  }
  for (const sourceSegment of row.segments) {
    const { chordLines, segments } = splitPairSegment(sourceSegment, maxColumns);
    if (chordLines.length) {
      flush();
      for (const line of chordLines) lines.push({ kind: "chords", height: 15, chords: [line] });
    }
    for (const segment of segments) {
      if (used + segment.width > maxColumns) flush();
      current.push(segment);
      used += segment.width;
    }
  }
  flush();
  return lines;
}

function wrapChords(row, maxColumns) {
  const lines = [];
  let current = [];
  let used = 0;
  function flush() {
    if (current.length) lines.push({ kind: "chords", height: 15, chords: current });
    current = [];
    used = 0;
  }
  for (const token of row.tokens) {
    const chordLines = wrapChordLabel(token.chord.display, maxColumns);
    const chord = chordLines.pop();
    if (chordLines.length) {
      flush();
      for (const line of chordLines) lines.push({ kind: "chords", height: 15, chords: [line] });
    }
    const width = Array.from(chord).length;
    if (used + width + (current.length ? 2 : 0) > maxColumns) flush();
    used += width + (current.length ? 2 : 0);
    current.push(chord);
  }
  flush();
  return lines;
}

function layoutRows(song, maxColumns) {
  const rows = [];
  song.musicBlocks.forEach((block, blockIndex) => {
    block.sections.forEach((section, sectionIndex) => {
      if ((blockIndex || sectionIndex) && rows.at(-1)?.kind !== "blank") rows.push({ kind: "blank", height: 7 });
      section.rows.forEach((row) => {
        if (row.kind === "pair") rows.push(...wrapPair(row, maxColumns));
        else if (row.kind === "chords") rows.push(...wrapChords(row, maxColumns));
        else if (row.kind === "blank") rows.push({ kind: "blank", height: 7 });
        else if (row.kind === "raw") {
          rows.push(...splitHard(row.text, maxColumns).map((text) => ({ kind: "raw", text, height: 13 })));
        } else {
          rows.push(...wrapText(row.text, maxColumns).map((text) => ({ kind: "text", text, height: 13 })));
        }
      });
    });
  });
  return rows;
}

function layoutNote(value, maxColumns) {
  const note = value?.trim();
  if (!note) return [];
  const lines = note.split(/\r\n?|\n/).flatMap((line) => wrapText(line, maxColumns));
  return [
    { kind: "note-label", text: "Nota del brano", height: 15 },
    ...lines.map((text) => ({ kind: "note", text, height: 13 })),
    { kind: "blank", height: 9 },
  ];
}

export function layoutSongForPdf(song, delta, options = {}) {
  const maxColumns = options.maxColumns || DEFAULT_MAX_COLUMNS;
  const transposedSong = transposeSong(song, delta);
  const rows = [...layoutNote(song.note, maxColumns), ...layoutRows(transposedSong, maxColumns)];
  const pages = [[]];
  const pageTop = PAGE_SIZE.height - MARGINS.top - HEADER_HEIGHT;
  const pageBottom = MARGINS.bottom + FOOTER_HEIGHT;
  let cursor = pageTop;

  for (const row of rows) {
    if (cursor - row.height < pageBottom) {
      pages.push([]);
      cursor = pageTop;
    }
    const positioned = { ...row, y: cursor - row.height };
    pages.at(-1).push(positioned);
    cursor -= row.height;
  }

  return {
    pageSize: PAGE_SIZE,
    margins: MARGINS,
    headerHeight: HEADER_HEIGHT,
    footerHeight: FOOTER_HEIGHT,
    maxColumns,
    meta: {
      title: song.title,
      artist: song.artist,
      sourceUrl: song.sourceUrl,
      transpose: delta,
      transposeLabel: transposeLabel(delta),
    },
    pages,
  };
}
