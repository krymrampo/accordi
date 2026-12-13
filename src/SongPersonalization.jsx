import { useEffect, useId, useRef, useState } from "react";
import { ChevronIcon, TrashIcon } from "./Icons.jsx";
import { formatChordLabel } from "./music.js";
import {
  chordSymbol,
  chordWithEdit,
  EMPTY_PERSONALIZATION,
  readSongPersonalization,
  SONG_NOTE_MAX_LENGTH,
  songPersonalizationKey,
  writeSongPersonalization,
} from "./songPersonalization.js";

function readLocalSong(path) {
  try {
    return readSongPersonalization(window.localStorage, path);
  } catch {
    return EMPTY_PERSONALIZATION;
  }
}

export function useSongPersonalization(path) {
  const [session, setSession] = useState(() => ({ path, value: readLocalSong(path), unsaved: false }));
  const current = session.path === path ? session : { path, value: EMPTY_PERSONALIZATION, unsaved: false };

  useEffect(() => {
    setSession({ path, value: readLocalSong(path), unsaved: false });
    function syncSong(event) {
      if (event.key !== null && event.key !== songPersonalizationKey(path)) return;
      const value = readLocalSong(path);
      setSession((previous) => previous.path === path && !previous.unsaved ? { path, value, unsaved: false } : previous);
    }
    window.addEventListener("storage", syncSong);
    return () => window.removeEventListener("storage", syncSong);
  }, [path]);

  function update(change) {
    const previous = current.unsaved ? current.value : readLocalSong(path);
    const value = change(previous);
    if (value === previous && !current.unsaved) return;
    try {
      writeSongPersonalization(window.localStorage, path, value);
      setSession({ path, value, unsaved: false });
    } catch {
      setSession({ path, value, unsaved: true });
    }
  }

  return { ...current, update };
}

export function SongNote({ value, onChange, onFocus }) {
  const id = useId();
  return (
    <div className="song-note">
      <label htmlFor={id}>Nota del brano</label>
      <textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        rows={2}
        maxLength={SONG_NOTE_MAX_LENGTH}
        placeholder="Es. Ripeti il ritornello finale"
      />
      {value.trim() ? (
        <p className="song-note-print"><strong>Nota del brano</strong>{"\n"}{value.trim()}</p>
      ) : null}
    </div>
  );
}

export function ChordEditor({ target, options, transpose, onClose }) {
  const headingId = useId();
  const selectId = useId();
  const annotationId = useId();
  const dialogRef = useRef(null);
  const selectRef = useRef(null);
  const resultRef = useRef(undefined);
  const currentSymbol = chordSymbol(target.chord);
  const currentAnnotation = target.chord.annotation ?? "";
  const [selected, setSelected] = useState(currentSymbol);
  const [annotation, setAnnotation] = useState(currentAnnotation);
  const trimmedAnnotation = annotation.trim();
  const changed = selected !== currentSymbol || trimmedAnnotation !== currentAnnotation;
  const preview = formatChordLabel(chordWithEdit(target.chord, selected, trimmedAnnotation), transpose, target.key);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) {
      // Some touch browsers don't focus a button when it is tapped.
      target.trigger.focus({ preventScroll: true });
      dialog.showModal();
      selectRef.current.focus({ preventScroll: true });
    }
  }, [target]);

  function close(result) {
    const dialog = dialogRef.current;
    if (!dialog.open || dialog.classList.contains("is-closing")) return;
    resultRef.current = result;
    dialog.classList.add("is-closing");
    const exit = dialog.getAnimations?.().find((animation) => animation.transitionProperty === "opacity");
    function finish() {
      if (dialog.isConnected && dialog.open) dialog.close();
    }
    if (exit) exit.finished.then(finish, finish);
    else finish();
  }

  return (
    <dialog
      ref={dialogRef}
      className="chord-editor"
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClose={() => onClose(resultRef.current)}
    >
      <form className="chord-editor-form" onSubmit={(event) => {
        event.preventDefault();
        if (changed) close({ symbol: selected, annotation: trimmedAnnotation });
      }}>
        <header className="chord-editor-heading">
          <h2 id={headingId}>Modifica accordo</h2>
        </header>
        <div className="chord-editor-field">
          <label htmlFor={selectId}>Sostituisci con</label>
          <div className="chord-editor-picker">
            <select ref={selectRef} id={selectId} name="chord" value={selected} onChange={(event) => setSelected(event.target.value)}>
              {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
            <ChevronIcon />
          </div>
        </div>
        <div className="chord-editor-field">
          <label htmlFor={annotationId}>Nota sull’accordo</label>
          <input
            id={annotationId}
            name="annotation"
            type="text"
            placeholder="Es. x2"
            value={annotation}
            onChange={(event) => setAnnotation(event.target.value)}
          />
        </div>
        <p className="chord-editor-preview">
          <span>Anteprima</span>
          <strong>{preview}</strong>
        </p>
        <button type="submit" className="chord-editor-save" disabled={!changed}>Salva</button>
        <div className="chord-editor-actions">
          <button type="button" className="chord-editor-remove" onClick={() => close(null)}><TrashIcon />Rimuovi accordo</button>
          <button type="button" className="chord-editor-cancel" onClick={() => close()}>Annulla</button>
        </div>
      </form>
    </dialog>
  );
}
