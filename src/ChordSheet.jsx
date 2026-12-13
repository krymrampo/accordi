import { memo, useEffect, useMemo, useRef, useState } from "react";
import { transposeMusicBlock } from "./music.js";
import { chordPosition } from "./songPersonalization.js";

function ChordLabel({ chord, position, musicKey, onEdit }) {
  if (!chord) return <span className="music-chord is-empty" aria-hidden="true">{"\u00a0"}</span>;
  const className = `music-chord${chord.annotation ? " is-annotated" : ""}`;
  if (!onEdit) return <span className={className}>{chord.display}</span>;
  return (
    <button
      type="button"
      className={`${className} music-chord-button`}
      aria-label={`Modifica accordo ${chord.display}`}
      aria-haspopup="dialog"
      onClick={(event) => onEdit({ chord, position, key: musicKey, trigger: event.currentTarget })}
    >
      {chord.display}
    </button>
  );
}

function PairRow({ row, position, musicKey, onEdit }) {
  return (
    <div className="music-row music-pair-row">
      <div className="music-pair-track">
        {row.segments.map((segment, index) => {
          const chordLen = Array.from(segment.chord?.display ?? "").length;
          const annotated = Boolean(segment.chord?.annotation);
          const segmentCh = Math.max(segment.width, annotated ? 0 : chordLen, 1);
          return (
            <span
              className="music-segment"
              key={index}
              style={{ "--segment-ch": segmentCh, "--annotated-ch": annotated ? chordLen : 0 }}
            >
              <ChordLabel chord={segment.chord} position={position(index)} musicKey={musicKey} onEdit={onEdit} />
              <span className="music-lyric">{segment.text || "\u00a0"}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}


function MusicRow({ row, position, musicKey, onEdit }) {
  if (row.kind === "pair") return <PairRow row={row} position={position} musicKey={musicKey} onEdit={onEdit} />;
  if (row.kind === "chords") {
    if (!row.tokens.length) return null;
    return (
      <div className="music-row music-progression">
        {row.tokens.map((token, index) => (
          <ChordLabel
            key={token.start}
            chord={token.chord}
            position={position(token.slotIndex ?? index)}
            musicKey={musicKey}
            onEdit={onEdit}
          />
        ))}
      </div>
    );
  }
  if (row.kind === "blank") return <div className="music-row music-blank" aria-hidden="true" />;
  if (row.kind === "raw") return <div className="music-row music-raw" tabIndex="0">{row.text}</div>;
  return <div className="music-row music-text">{row.text}</div>;
}

export const ChordSheet = memo(function ChordSheet({ block, blockIndex, transpose, fontSize = 16, onEdit }) {
  const renderedBlock = useMemo(() => transposeMusicBlock(block, transpose), [block, transpose]);
  const scrollRef = useRef(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport) return undefined;

    const updateOverflow = () => {
      setIsOverflowing(viewport.scrollWidth > viewport.clientWidth + 1);
    };
    const frame = window.requestAnimationFrame(updateOverflow);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(updateOverflow) : null;
    observer?.observe(viewport);
    if (viewport.firstElementChild) observer?.observe(viewport.firstElementChild);
    window.addEventListener("resize", updateOverflow);

    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", updateOverflow);
    };
  }, [renderedBlock, fontSize]);

  return (
    <section
      className={`chord-sheet${isOverflowing ? " is-overflowing" : ""}`}
      aria-label="Testo e accordi"
      style={{ "--reader-font-size": `${fontSize}px` }}
    >
      {isOverflowing ? <p className="chord-scroll-hint" aria-hidden="true">Scorri lateralmente <span>→</span></p> : null}
      <div
        className="chord-sheet-scroll"
        ref={scrollRef}
        tabIndex="0"
        aria-label={isOverflowing ? "Testo e accordi, scorri lateralmente per leggere le righe complete" : "Testo e accordi"}
      >
        <div className="chord-sheet-content">
          {renderedBlock.sections.map((section, sectionIndex) => (
            <div className="music-section" data-key={section.transposedKey || undefined} key={`${section.key || "section"}-${sectionIndex}`}>
              {section.rows.map((row, rowIndex) => (
                <MusicRow
                  key={`${row.kind}-${rowIndex}`}
                  row={row}
                  position={(slot) => chordPosition(blockIndex, sectionIndex, rowIndex, slot)}
                  musicKey={section.key}
                  onEdit={onEdit}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
});
