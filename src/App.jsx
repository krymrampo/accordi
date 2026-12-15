import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChordSheet } from "./ChordSheet.jsx";
import { ChordEditor, SongNote, useSongPersonalization } from "./SongPersonalization.jsx";
import {
  BookmarkIcon,
  ChevronIcon,
  DownloadIcon,
  ExternalIcon,
  MoonIcon,
  PlayIcon,
  PrintIcon,
  ReaderIcon,
  ResetIcon,
  SearchIcon,
  ShareIcon,
  SunIcon,
  TrashIcon,
} from "./Icons.jsx";
import { parseSongPage, SOURCE_ORIGIN } from "./music.js";
import {
  readerFontPercentage,
  READER_FONT_DEFAULT,
  READER_FONT_MAX,
  READER_FONT_MIN,
} from "./readerPreferences.js";
import {
  readSavedPages,
  rememberSavedPage,
  removeSavedPage,
  TRANSPOSE_MAX,
  TRANSPOSE_MIN,
  updateSavedPagePreferences,
} from "./savedPages.js";
import { extractSearchResults, getSearchTerm, searchSavedPages } from "./searchResults.js";
import { fetchPage, readCachedPage } from "./pageCache.js";
import { createSongShareUrl, readSongShare, sheetFingerprint } from "./songShare.js";
import { applyChordEdits, chordOptions, chordSymbol, musicRevision, originalChordAt, sameChordEdit, updateChordEdit } from "./songPersonalization.js";


const EMPTY_PDF_STATE = { status: "idle", file: null, song: null, transpose: 0, message: "", error: "" };

function normalizePath(value) {
  try {
    const url = new URL(value, window.location.origin);
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}

function transposeLabel(value) {
  return value > 0 ? `+${value}` : String(value);
}

function displaySongTitle(value) {
  return String(value || "Brano").replace(/\s*:\s*chords?\s*$/i, "");
}

function SavedPreferenceSummary({ item }) {
  return (
    <span className="saved-item-preferences" aria-label={`Trasposizione ${transposeLabel(item.transpose)}, testo ${readerFontPercentage(item.fontSize)}%`}>
      <small>Trasposizione {transposeLabel(item.transpose)}</small>
      <small>Testo {readerFontPercentage(item.fontSize)}%</small>
    </span>
  );
}

function SongSavedLibrary({ currentPath, items, onNavigate }) {
  return (
    <aside className="song-saved-library" aria-labelledby="song-saved-library-title">
      <div className="song-saved-library-heading">
        <BookmarkIcon />
        <h2 id="song-saved-library-title">I miei brani</h2>
        <span>{items.length}</span>
      </div>
      {items.length ? (
        <ul className="song-saved-list">
          {items.map((item) => (
            <li key={item.path}>
              <button onClick={() => onNavigate(item.path)} aria-current={item.path === currentPath ? "page" : undefined}>
                <span className="song-saved-copy">
                  <strong>{item.title}</strong>
                  {item.artist ? <small>{item.artist}</small> : null}
                  <SavedPreferenceSummary item={item} />
                </span>
                <ChevronIcon />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="song-saved-empty">I brani aperti compariranno qui.</p>
      )}
    </aside>
  );
}

function LiveSearchForm({
  variant = "home",
  query,
  setQuery,
  savedPages,
  onNavigate,
  onSearch,
  isSearching = false,
  autoFocus = false,
  placeholder,
}) {
  const [isFocused, setIsFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [remoteResults, setRemoteResults] = useState([]);
  const [isRemoteSearching, setIsRemoteSearching] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const searchCacheRef = useRef(new Map());
  const formRef = useRef(null);
  const blurTimeoutRef = useRef(null);

  useEffect(() => {
    return () => {
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    };
  }, []);

  const trimmedQuery = query.trim();
  const hasMinChars = trimmedQuery.length >= 2;

  const localMatches = useMemo(() => {
    if (!hasMinChars) return [];
    return searchSavedPages(savedPages, trimmedQuery, 5);
  }, [savedPages, trimmedQuery, hasMinChars]);

  useEffect(() => {
    setRemoteResults([]);
    setRemoteError(false);
    setHighlightedIndex(-1);
    if (!hasMinChars || !isFocused) {
      setIsRemoteSearching(false);
      return undefined;
    }

    const cacheKey = trimmedQuery.toLowerCase();
    if (searchCacheRef.current.has(cacheKey)) {
      setRemoteResults(searchCacheRef.current.get(cacheKey));
      setIsRemoteSearching(false);
      return undefined;
    }

    const controller = new AbortController();
    setIsRemoteSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const requestUrl = `/api/page?path=${encodeURIComponent(`/?s=${encodeURIComponent(trimmedQuery)}`)}`;
        const response = await fetch(requestUrl, { signal: controller.signal });
        if (!response.ok) throw new Error("Search failed");
        const { html } = await response.json();
        if (controller.signal.aborted) return;
        if (typeof html !== "string") throw new Error("Invalid search response");
        const doc = new DOMParser().parseFromString(html, "text/html");
        const results = extractSearchResults(doc, trimmedQuery, 8);
        if (searchCacheRef.current.size > 50) {
          const oldest = searchCacheRef.current.keys().next().value;
          searchCacheRef.current.delete(oldest);
        }
        searchCacheRef.current.set(cacheKey, results);
        setRemoteResults(results);
      } catch (error) {
        if (!controller.signal.aborted) {
          setRemoteResults([]);
          setRemoteError(true);
        }
      } finally {
        if (!controller.signal.aborted) setIsRemoteSearching(false);
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, hasMinChars, isFocused]);

  const uniqueRemoteResults = useMemo(() => {
    const localPaths = new Set(localMatches.map((m) => m.path));
    return remoteResults.filter((m) => !localPaths.has(m.path));
  }, [localMatches, remoteResults]);

  const combinedItems = useMemo(() => [
    ...localMatches.map((item) => ({ ...item, isSaved: true })),
    ...uniqueRemoteResults.map((item) => ({ ...item, isSaved: false })),
  ], [localMatches, uniqueRemoteResults]);

  const isDropdownVisible = isFocused && hasMinChars;

  useEffect(() => {
    if (isDropdownVisible && highlightedIndex >= 0) {
      formRef.current?.querySelector(`[id="live-search-${variant}-option-${highlightedIndex}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [highlightedIndex, isDropdownVisible, variant]);

  function handleSubmit(event) {
    if (event) event.preventDefault();
    if (!trimmedQuery) return;
    setIsFocused(false);
    onSearch(trimmedQuery);
  }

  function handleKeyDown(event) {
    if (!isDropdownVisible || combinedItems.length === 0) {
      if (event.key === "Escape") setIsFocused(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev < combinedItems.length - 1 ? prev + 1 : 0));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : combinedItems.length - 1));
    } else if (event.key === "Enter") {
      if (highlightedIndex >= 0 && highlightedIndex < combinedItems.length) {
        event.preventDefault();
        const selected = combinedItems[highlightedIndex];
        setIsFocused(false);
        onNavigate(selected.path);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsFocused(false);
    }
  }

  function handleSelect(path) {
    if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    setIsFocused(false);
    onNavigate(path);
  }

  function handleFocus() {
    if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    setIsFocused(true);
  }

  function handleBlur() {
    blurTimeoutRef.current = setTimeout(() => {
      setIsFocused(false);
    }, 180);
  }

  const isHome = variant === "home";

  return (
    <form
      ref={formRef}
      className={isHome ? "home-search" : "search"}
      onSubmit={handleSubmit}
      role="search"
    >
      <input
        autoFocus={autoFocus}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isDropdownVisible}
        aria-controls={isDropdownVisible ? `live-search-${variant}` : undefined}
        aria-activedescendant={isDropdownVisible && combinedItems[highlightedIndex]
          ? `live-search-${variant}-option-${highlightedIndex}` : undefined}
        aria-label={isHome ? "Cerca un brano o un artista" : "Cerca una canzone o un artista"}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setHighlightedIndex(-1);
        }}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
      />
      <button
        type="submit"
        disabled={isSearching}
        aria-label={isSearching ? "Ricerca in corso" : "Cerca"}
      >
        <SearchIcon />
        {isHome ? <span>Cerca</span> : null}
      </button>

      {isDropdownVisible ? (
        <div className="live-search-dropdown">
            <div className="live-search-list" id={`live-search-${variant}`} role="listbox" aria-label="Suggerimenti brani">
              {localMatches.length > 0 ? (
                <div className="live-search-group" role="group" aria-label="Brani salvati">
                  <div className="live-search-heading">Brani salvati</div>
                  {localMatches.map((item) => {
                    const idx = combinedItems.findIndex((r) => r.path === item.path);
                    const isSelected = idx === highlightedIndex;
                    return (
                      <button
                        type="button"
                        key={item.path}
                        className={`live-search-item is-saved${isSelected ? " is-selected" : ""}`}
                        role="option"
                        id={`live-search-${variant}-option-${idx}`}
                        tabIndex={-1}
                        aria-selected={isSelected}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onMouseDown={(e) => e.preventDefault()}
                        onTouchEnd={(e) => {
                          e.preventDefault();
                          handleSelect(item.path);
                        }}
                        onClick={() => handleSelect(item.path)}
                      >
                        <div className="live-search-item-main">
                          <span className="live-search-item-title">{item.title}</span>
                          {item.artist ? <span className="live-search-item-artist">{item.artist}</span> : null}
                        </div>
                        <span className="live-saved-badge">
                          <BookmarkIcon /> Salvato
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {uniqueRemoteResults.length > 0 ? (
                <div className="live-search-group" role="group" aria-label="Risultati online">
                  <div className="live-search-heading">Risultati online</div>
                  {uniqueRemoteResults.map((item) => {
                    const idx = combinedItems.findIndex((r) => r.path === item.path);
                    const isSelected = idx === highlightedIndex;
                    return (
                      <button
                        type="button"
                        key={item.path}
                        className={`live-search-item${isSelected ? " is-selected" : ""}`}
                        role="option"
                        id={`live-search-${variant}-option-${idx}`}
                        tabIndex={-1}
                        aria-selected={isSelected}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onMouseDown={(e) => e.preventDefault()}
                        onTouchEnd={(e) => {
                          e.preventDefault();
                          handleSelect(item.path);
                        }}
                        onClick={() => handleSelect(item.path)}
                      >
                        <div className="live-search-item-main">
                          <span className="live-search-item-title">{item.title}</span>
                          {item.artist ? <span className="live-search-item-artist">{item.artist}</span> : null}
                        </div>
                        <span className="live-search-item-arrow" aria-hidden="true">→</span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          {isRemoteSearching ? (
            <div className="live-search-status" role="status">
              <span className="live-search-spinner" aria-hidden="true" /> Ricerca suggerimenti in corso…
            </div>
          ) : remoteError ? (
            <div className="live-search-status" role="status">Suggerimenti online non disponibili. Puoi cercare tra i brani salvati o riprovare con Cerca.</div>
          ) : combinedItems.length === 0 ? (
            <div className="live-search-status" role="status">Nessun brano trovato per “{trimmedQuery}”</div>
          ) : null}

          <button
            type="button"
            className="live-search-all"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleSubmit()}
          >
            <span>Vedi tutti i risultati per “{trimmedQuery}”</span>
            <span className="live-search-all-key">Invio ↵</span>
          </button>
        </div>
      ) : null}
    </form>
  );
}

export function App() {
  const [path, setPath] = useState(() => normalizePath(window.location.href));
  const [page, setPage] = useState(() => normalizePath(window.location.href) === "/"
    ? { status: "home", html: "", title: "" }
    : { status: "loading", html: "", title: "" });
  const [query, setQuery] = useState(() => getSearchTerm(normalizePath(window.location.href)));
  const [requestVersion, setRequestVersion] = useState(0);
  const [transpose, setTranspose] = useState(0);
  const [autoScroll, setAutoScroll] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(1);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [savedPages, setSavedPages] = useState(() => readSavedPages(window.localStorage));
  const [savedFilter, setSavedFilter] = useState("");
  const [savedSort, setSavedSort] = useState("recent");
  const [pdfState, setPdfState] = useState(EMPTY_PDF_STATE);
  const pdfRequest = useRef(0);
  const [readerFontSize, setReaderFontSize] = useState(READER_FONT_DEFAULT);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [editingChord, setEditingChord] = useState(null);
  const [chordUndo, setChordUndo] = useState(null);
  const [shareStatus, setShareStatus] = useState("");
  const [shareLink, setShareLink] = useState("");
  const [incomingShare, setIncomingShare] = useState(null);
  const processedShare = useRef("");
  const headerRef = useRef(null);
  const [theme, setTheme] = useState(() => {
    try {
      const saved = window.localStorage.getItem("accordi-clean:theme");
      if (saved === "dark" || saved === "light") return saved;
    } catch {}
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    return "light";
  });

  const isChordPage = useMemo(() => path.startsWith("/accordi/"), [path]);
  const isHome = path === "/";
  const sourceSong = isChordPage && page.song?.sourcePath === path ? page.song : null;
  const personalization = useSongPersonalization(isChordPage ? path : "");
  const { note, revisions } = personalization.value;
  const revision = useMemo(() => sourceSong ? musicRevision(sourceSong) : null, [sourceSong]);
  const edits = revisions[revision];
  const hasOlderEdits = !edits && Object.keys(revisions).length > 0;
  const editedSong = useMemo(() => sourceSong && applyChordEdits(sourceSong, edits), [sourceSong, edits]);
  const exportSong = useMemo(() => editedSong && { ...editedSong, note }, [editedSong, note]);
  const editorOptions = useMemo(() => editingChord && sourceSong
    ? chordOptions(sourceSong, transpose, editingChord.key, chordSymbol(editingChord.chord))
    : [], [editingChord, sourceSong, transpose]);

  useEffect(() => {
    const updateHeight = () => {
      document.documentElement.style.setProperty("--header-height", `${headerRef.current?.getBoundingClientRect().height || 0}px`);
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(headerRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.getElementById("theme-color-meta") || document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme === "dark" ? "#121316" : "#fbfaf7");
    }
    try {
      window.localStorage.setItem("accordi-clean:theme", theme);
    } catch {}
  }, [theme]);

  function toggleTheme() {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }

  function navigate(nextPath) {
    const cleanPath = normalizePath(nextPath);
    setAutoScroll(false);
    window.history.pushState({}, "", cleanPath);
    setPath(cleanPath);
    invalidatePdf();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
    setQuery(getSearchTerm(path));
  }, [path]);

  useEffect(() => {
    function onPopState() {
      setPath(normalizePath(window.location.href));
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const markOnline = () => setOnline(true);
    const markOffline = () => setOnline(false);
    window.addEventListener("online", markOnline);
    window.addEventListener("offline", markOffline);
    return () => {
      window.removeEventListener("online", markOnline);
      window.removeEventListener("offline", markOffline);
    };
  }, []);

  useEffect(() => {
    if (!isChordPage || page.status !== "ready") return undefined;
    let lock = null;
    let disposed = false;
    let pending = false;

    async function obtainWakeLock() {
      if (disposed || pending || document.visibilityState !== "visible" || (lock && !lock.released)) return;
      if (!navigator.wakeLock?.request) return;
      pending = true;
      try {
        const acquired = await navigator.wakeLock.request("screen");
        if (disposed || document.visibilityState !== "visible") {
          await acquired.release();
          return;
        }
        lock = acquired;
        setWakeLockActive(true);
        acquired.addEventListener("release", () => {
          if (lock === acquired) {
            lock = null;
            if (!disposed) setWakeLockActive(false);
          }
        });
      } catch {
        if (!disposed) setWakeLockActive(false);
      } finally {
        pending = false;
      }
    }

    obtainWakeLock();
    document.addEventListener("visibilitychange", obtainWakeLock);
    window.addEventListener("focus", obtainWakeLock);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", obtainWakeLock);
      window.removeEventListener("focus", obtainWakeLock);
      lock?.release().catch(() => {});
      setWakeLockActive(false);
    };
  }, [isChordPage, page.status, path]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const searchTerm = getSearchTerm(path);
    const saved = readSavedPages(window.localStorage);
    const savedPage = saved.find((item) => item.path === path);
    setTranspose(savedPage?.transpose ?? 0);
    setReaderFontSize(savedPage?.fontSize ?? READER_FONT_DEFAULT);
    invalidatePdf();
    setAutoScroll(false);
    setEditingChord(null);
    setChordUndo(null);

    if (path === "/") {
      document.title = "Accordi dal Krym · Cerca un brano";
      setSavedPages(saved);
      setPage({ status: "home", html: "", title: "" });
      return () => controller.abort();
    }

    setPage({ status: searchTerm ? "searching" : "loading", html: "", title: "" });
    const localMatches = searchSavedPages(saved, searchTerm);
    if (!navigator.onLine && searchTerm) {
      document.title = `Risultati salvati per “${searchTerm}” · Accordi dal Krym`;
      setPage({ status: "local-search", html: "", title: `Risultati salvati per “${searchTerm}”`, matches: localMatches });
      return () => controller.abort();
    }

    const requestUrl = `/api/page?path=${encodeURIComponent(path)}`;
    let cachedHtml = null;

    function showSong(html, source, refreshing = false) {
      const song = parseSongPage(html, path);
      if (signal.aborted) return;
      document.title = `${song.title} · Accordi dal Krym`;
      setPage({ status: "ready", song, title: song.title, source, refreshing });
      setSavedPages(rememberSavedPage(window.localStorage, path, song.title, song.artist));
    }

    async function loadPage() {
      try {
        if (isChordPage) {
          const cached = await readCachedPage(requestUrl);
          if (signal.aborted) return;
          if (cached) {
            cachedHtml = cached.html;
            showSong(cached.html, "saved", true);
          }
        }
        const { html, fromCache } = await fetchPage(requestUrl, signal);
        if (signal.aborted) return;
        if (searchTerm) {
          const doc = new DOMParser().parseFromString(html, "text/html");
          const matches = extractSearchResults(doc, searchTerm);
          const title = `Risultati per “${searchTerm}”`;
          document.title = `${title} · Accordi dal Krym`;
          setPage({ status: "search-results", html: "", title, matches });
        } else if (cachedHtml !== null) {
          const pendingSong = !fromCache && html !== cachedHtml ? parseSongPage(html, path) : null;
          setPage((current) => ({
            ...current,
            source: fromCache || pendingSong ? "saved" : "network",
            refreshing: false,
            pendingSong,
          }));
        } else {
          showSong(html, fromCache ? "saved" : "network");
        }
      } catch (error) {
        if (signal.aborted) return;
        if (cachedHtml !== null) {
          setPage((current) => ({ ...current, source: "saved", refreshing: false }));
          return;
        }
        if (searchTerm) {
          if (localMatches.length) {
            const title = `Risultati salvati per “${searchTerm}”`;
            document.title = `${title} · Accordi dal Krym`;
            setPage({
              status: "local-search", html: "", title, matches: localMatches,
              notice: "La ricerca online non è disponibile: mostro i brani salvati su questo dispositivo.",
            });
          } else {
            setPage({ status: "search-error", html: "", title: "Ricerca online non disponibile" });
          }
          return;
        }
        setPage({ status: "error", html: "", title: error.message });
      }
    }
    loadPage();
    return () => controller.abort();
  }, [path, requestVersion, isChordPage]);

  function applySongUpdate() {
    if (!page.pendingSong) return;
    const song = page.pendingSong;
    document.title = `${song.title} · Accordi dal Krym`;
    setPage({ status: "ready", song, title: song.title, source: "network", refreshing: false });
    setSavedPages(rememberSavedPage(window.localStorage, path, song.title, song.artist));
    invalidatePdf();
    setEditingChord(null);
    setChordUndo(null);
  }

  useEffect(() => {
    if (!autoScroll) return undefined;
    // At 1× the reader advances one CSS pixel every 160 ms.
    const intervalMs = Math.round(160 / scrollSpeed);
    let isUserInteracting = false;
    let resumeTimeout = null;

    const pauseInteraction = () => {
      isUserInteracting = true;
      if (resumeTimeout) window.clearTimeout(resumeTimeout);
    };

    const resumeInteraction = (delay = 600) => {
      if (resumeTimeout) window.clearTimeout(resumeTimeout);
      resumeTimeout = window.setTimeout(() => {
        isUserInteracting = false;
      }, delay);
    };

    const onTouchStart = () => pauseInteraction();
    const onTouchEnd = () => resumeInteraction(600);
    const onWheel = () => {
      pauseInteraction();
      resumeInteraction(800);
    };
    const onKeyDown = (e) => {
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Space", " "].includes(e.key)) {
        pauseInteraction();
        resumeInteraction(800);
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKeyDown, { passive: true });

    const timer = window.setInterval(() => {
      if (isUserInteracting) return;
      const atBottom = Math.ceil(window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 4;
      if (atBottom) {
        setAutoScroll(false);
        return;
      }
      window.scrollBy({ top: 1, behavior: "instant" });
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
      if (resumeTimeout) window.clearTimeout(resumeTimeout);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [autoScroll, scrollSpeed]);

  function removeSavedPageItem(pathToRemove, event) {
    event.stopPropagation();
    setSavedPages(removeSavedPage(window.localStorage, pathToRemove));
  }

  const filteredSavedPages = useMemo(() => {
    let list = savedPages;
    if (savedFilter.trim()) {
      const term = savedFilter.trim().toLowerCase();
      list = list.filter((item) => `${item.title} ${item.artist}`.toLowerCase().includes(term));
    }
    if (savedSort === "title") {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [savedPages, savedFilter, savedSort]);


  function handleContentClick(event) {
    const link = event.target.closest("a[data-local]");
    if (!link || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    navigate(link.getAttribute("href"));
  }

  function handleSearch(term) {
    const rawTerm = typeof term === "string" ? term : query;
    if (!rawTerm.trim()) return;
    setRequestVersion((value) => value + 1);
    navigate(`/?s=${encodeURIComponent(rawTerm.trim())}`);
  }

  useEffect(() => {
    if (!sourceSong || !window.location.hash.startsWith("#brano=")) return;
    const hash = window.location.hash;
    if (processedShare.current === hash) return;
    processedShare.current = hash;
    const shared = readSongShare(hash);
    if (!shared) {
      setShareStatus("Il link condiviso non è valido.");
    } else if (shared.fingerprint !== sheetFingerprint(revision)) {
      setShareStatus("Questa versione del brano è diversa da quella condivisa: gli accordi non sono stati importati.");
    } else {
      const existing = personalization.value;
      if (existing.note || Object.keys(existing.revisions).length) {
        setIncomingShare(shared);
      } else {
        applySharedSong(shared);
      }
    }
  }, [sourceSong, revision]);

  function applySharedSong(shared) {
    personalization.update(() => ({ note: shared.note, revisions: { [revision]: shared.edits } }));
    setTranspose(shared.transpose);
    setSavedPages(updateSavedPagePreferences(window.localStorage, path, { transpose: shared.transpose }));
    setIncomingShare(null);
    setShareStatus("Brano condiviso importato su questo dispositivo.");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
    invalidatePdf();
  }

  async function shareSong() {
    setShareLink("");
    const url = createSongShareUrl(window.location.origin, path, revision, edits, note, transpose);
    try {
      if (navigator.share) {
        await navigator.share({ title: displaySongTitle(sourceSong.title), url });
        setShareStatus("");
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setShareStatus("Link copiato: invialo a chi vuoi.");
      } else {
        setShareStatus("Copia il link qui sotto e invialo a chi vuoi.");
        setShareLink(url);
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        setShareStatus("Copia il link qui sotto e invialo a chi vuoi.");
        setShareLink(url);
      }
    }
  }

  function changeTranspose(nextValue) {
    const normalized = Math.max(TRANSPOSE_MIN, Math.min(TRANSPOSE_MAX, nextValue));
    setTranspose(normalized);
    setSavedPages(updateSavedPagePreferences(window.localStorage, path, { transpose: normalized }));
    invalidatePdf();
  }

  function changeReaderFontSize(nextValue) {
    const normalized = Math.max(READER_FONT_MIN, Math.min(READER_FONT_MAX, Math.round(nextValue)));
    setReaderFontSize(normalized);
    setSavedPages(updateSavedPagePreferences(window.localStorage, path, { fontSize: normalized }));
  }

  function invalidatePdf() {
    pdfRequest.current += 1;
    setPdfState(EMPTY_PDF_STATE);
  }

  function changeSongNote(value) {
    personalization.update((current) => ({ ...current, note: value }));
    invalidatePdf();
  }

  const openChordEditor = useCallback((target) => {
    setAutoScroll(false);
    setEditingChord(target);
  }, []);

  function closeChordEditor(selection) {
    const target = editingChord;
    setEditingChord(null);
    if (selection === undefined || !sourceSong || !target) return;

    const { position, trigger } = target;
    const original = chordSymbol(originalChordAt(sourceSong, position));
    let replacement = selection;
    if (selection && !selection.annotation) {
      replacement = selection.symbol === original ? undefined : selection.symbol;
    }

    let previous;
    personalization.update((current) => {
      previous = current.revisions[revision]?.[position];
      return sameChordEdit(previous, replacement) ? current : updateChordEdit(current, revision, position, replacement);
    });
    if (sameChordEdit(previous, replacement)) return;

    const sheet = trigger.closest(".chord-sheet-scroll");
    if (replacement === null) sheet?.focus({ preventScroll: true });
    else if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      trigger.animate?.(
        [{ backgroundColor: "var(--chord-feedback)" }, { backgroundColor: "transparent" }],
        { duration: 440, easing: "ease-out" },
      );
    }
    setChordUndo({ position, previous, replacement, sheet });
    invalidatePdf();
  }

  function undoChordEdit() {
    const { position, previous, replacement, sheet } = chordUndo;
    personalization.update((current) => sameChordEdit(current.revisions[revision]?.[position], replacement)
      ? updateChordEdit(current, revision, position, previous)
      : current);
    sheet?.focus({ preventScroll: true });
    setChordUndo(null);
    invalidatePdf();
  }

  const visibleSongBlocks = useMemo(() => {
    if (page.status !== "ready") return [];
    const lastMusicIndex = page.song.contentBlocks.reduce((lastIndex, block, index) => (
      block.type === "music" ? index : lastIndex
    ), -1);
    return lastMusicIndex >= 0
      ? page.song.contentBlocks.slice(0, lastMusicIndex + 1)
      : page.song.contentBlocks;
  }, [page]);

  async function handlePdf() {
    if (!exportSong || pdfState.status === "preparing") return;
    const request = ++pdfRequest.current;
    setPdfState((current) => ({ ...current, status: "preparing", message: "", error: "" }));

    try {
      const pdfTools = await import("./songPdf.js");
      const isCurrentFile = pdfState.file && pdfState.song === exportSong && pdfState.transpose === transpose;
      const file = isCurrentFile ? pdfState.file : await pdfTools.createSongPdfFile(exportSong, transpose);
      if (request !== pdfRequest.current) return;

      if (pdfTools.canSharePdf(file)) {
        setPdfState({ status: "ready", file, song: exportSong, transpose, message: "PDF pronto: puoi salvarlo o condividerlo.", error: "" });
        try {
          await pdfTools.sharePdf(file, exportSong);
          if (request === pdfRequest.current) setPdfState({ ...EMPTY_PDF_STATE, message: "PDF consegnato al dispositivo." });
        } catch (error) {
          if (error?.name !== "AbortError" && error?.name !== "NotAllowedError") throw error;
        }
      } else {
        pdfTools.downloadPdf(file);
        setPdfState({ ...EMPTY_PDF_STATE, message: "Download del PDF avviato." });
      }
    } catch (error) {
      if (request !== pdfRequest.current) return;
      setPdfState((current) => ({
        ...current,
        status: current.file ? "ready" : "idle",
        message: "",
        error: error instanceof Error ? error.message : "Non riesco a creare il PDF.",
      }));
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Vai al contenuto</a>
      <header className="site-header" ref={headerRef}>
        <div className={`header-main${isHome ? " is-home" : ""}`}>
          <button className="brand" type="button" onClick={() => navigate("/")} aria-label="Accordi dal Krym, torna alla home">
            <img className="brand-mark" src="/icon.svg" width="36" height="36" alt="" />
            <span className="brand-wordmark">
              <span className="brand-label">ACCORDI</span>{" "}
              <span className="brand-name">DAL KRYM</span>
            </span>
          </button>
          <div className="header-actions">
            {!isHome ? (
              <LiveSearchForm
                variant="header"
                query={query}
                setQuery={setQuery}
                savedPages={savedPages}
                onNavigate={navigate}
                onSearch={handleSearch}
                isSearching={page.status === "searching"}
                placeholder="Cerca una canzone o un artista…"
              />
            ) : null}
            <button
              className="theme-toggle-btn"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Attiva modalità giorno" : "Attiva modalità notte"}
              title={theme === "dark" ? "Passa a modalità giorno" : "Passa a modalità notte (palco)"}
            >
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </button>
          </div>
        </div>
      </header>

      {isHome ? (
        <main className="home-layout" id="main-content">
          <section className="home-search-section" aria-labelledby="home-search-title">
            <p className="eyebrow">Il tuo canzoniere</p>
            <h1 id="home-search-title">Cerca un brano o un artista</h1>
            <LiveSearchForm
              variant="home"
              autoFocus
              query={query}
              setQuery={setQuery}
              savedPages={savedPages}
              onNavigate={navigate}
              onSearch={handleSearch}
              isSearching={page.status === "searching"}
              placeholder="Titolo del brano o nome dell’artista…"
            />
          </section>

          <section className="saved-library" aria-labelledby="saved-library-title">
            <div className="saved-library-heading">
              <div>
                <BookmarkIcon />
                <h2 id="saved-library-title">Brani salvati</h2>
              </div>
              <span>{savedFilter.trim() && `${filteredSavedPages.length} di `}{savedPages.length} {savedPages.length === 1 ? "brano" : "brani"}</span>
            </div>

            {savedPages.length > 0 ? (
              <div className="saved-library-controls">
                <input
                  type="search"
                  placeholder="Filtra brani salvati…"
                  value={savedFilter}
                  onChange={(e) => setSavedFilter(e.target.value)}
                  aria-label="Filtra tra i brani salvati"
                />
                <select
                  value={savedSort}
                  onChange={(e) => setSavedSort(e.target.value)}
                  aria-label="Ordinamento brani salvati"
                >
                  <option value="recent">Ordina per: Più recenti</option>
                  <option value="title">Ordina per: Titolo A-Z</option>
                </select>
              </div>
            ) : null}

            {filteredSavedPages.length ? (
              <ul className="home-saved-list">
                {filteredSavedPages.map((item) => (
                  <li key={item.path}>
                    <div className="home-saved-item">
                      <button className="saved-item-link" onClick={() => navigate(item.path)}>
                        <span>
                          <strong>{item.title}</strong>
                          {item.artist ? <small>{item.artist}</small> : null}
                          <SavedPreferenceSummary item={item} />
                        </span>
                        <ChevronIcon />
                      </button>
                      <button
                        className="remove-saved-btn"
                        onClick={(event) => removeSavedPageItem(item.path, event)}
                        aria-label={`Rimuovi ${item.title} dai brani salvati`}
                        title="Rimuovi dai brani salvati"
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : savedPages.length > 0 ? (
              <p className="home-saved-empty">Nessun brano salvato corrisponde al filtro inserito.</p>
            ) : (
              <p className="home-saved-empty">I brani che apri verranno salvati qui e resteranno disponibili anche offline.</p>
            )}
          </section>
        </main>
      ) : (
        <main className={`layout${page.status === "ready" ? " has-song-library" : ""}`} id="main-content">
          <section className="reader-panel">
            {page.status === "ready" ? (
              <div className="reader-meta">
                <div className="reader-meta-lead">
                  <ReaderIcon />
                  <span>Lettore senza interruzioni</span>
                  <span className={`connection-status ${online ? "is-online" : "is-offline"}`}>
                    <i aria-hidden="true" />{online ? "Online" : "Offline"}
                  </span>
                  {wakeLockActive ? (
                    <span className="wake-lock-badge" title="Lo schermo rimarrà sempre attivo durante l'esecuzione">
                      Schermo Attivo
                    </span>
                  ) : null}
                </div>
                <a href={`${SOURCE_ORIGIN}${path}`} target="_blank" rel="noreferrer">Apri originale <ExternalIcon /></a>
              </div>
            ) : null}
            {page.status === "ready" ? (
              <header className={`song-heading${sourceSong ? " has-song-note" : ""}`}>
                <h1>{displaySongTitle(page.song.title)}</h1>
                {page.song.artist ? <p>{page.song.artist}</p> : null}
              </header>
            ) : null}
            {sourceSong ? (
              <SongNote value={note} onChange={changeSongNote} onFocus={() => setAutoScroll(false)} />
            ) : null}
            {sourceSong && (personalization.unsaved || hasOlderEdits) ? (
              <p className="song-personalization-status" role="status">{personalization.unsaved
                ? "Salvataggio sul dispositivo non riuscito. Le modifiche restano disponibili finché questa pagina è aperta."
                : "Gli accordi personalizzati sono salvati per una versione precedente del brano."}</p>
            ) : null}
            {isChordPage && page.status === "ready" && page.source === "saved" ? (
              <div className="reader-cache-status">
                <p role="status">{page.refreshing
                  ? "Copia salvata · Verifico aggiornamenti…"
                  : page.pendingSong
                    ? "Copia salvata · È disponibile un aggiornamento."
                    : "Copia salvata · Aggiornamento online non disponibile."}</p>
                {page.pendingSong ? <button type="button" onClick={applySongUpdate}>Mostra aggiornamento</button> : null}
              </div>
            ) : null}
            {isChordPage && page.status === "ready" ? (
              <div className="music-toolbar" aria-label="Strumenti per gli accordi">
                <div className="toolbar-group toolbar-transpose" aria-label="Traspositore">
                  <span className="toolbar-label">Trasponi</span>
                  <button className="toolbar-square" disabled={transpose <= TRANSPOSE_MIN} onClick={() => changeTranspose(transpose - 1)} aria-label="Abbassa di un semitono">−</button>
                  <strong className="toolbar-value transpose-value">{transpose > 0 ? `+${transpose}` : transpose}</strong>
                  <button className="toolbar-square" disabled={transpose >= TRANSPOSE_MAX} onClick={() => changeTranspose(transpose + 1)} aria-label="Alza di un semitono">+</button>
                  <button className="toolbar-action toolbar-reset" disabled={transpose === 0} onClick={() => changeTranspose(0)} aria-label="Reimposta trasposizione">
                    <ResetIcon /><span>Reimposta</span>
                  </button>
                </div>
                <div className="toolbar-group toolbar-autoscroll" aria-label="Auto-scroll">
                  <button className={`toolbar-action${autoScroll ? " is-active" : ""}`} onClick={() => setAutoScroll((value) => !value)}>
                    <PlayIcon paused={autoScroll} /><span>{autoScroll ? "Ferma" : "Auto-scroll"}</span>
                  </button>
                  <select
                    className="toolbar-speed-select"
                    value={scrollSpeed}
                    onChange={(e) => setScrollSpeed(Number(e.target.value))}
                    aria-label="Velocità autoscroll"
                  >
                    {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((speed) => (
                      <option key={speed} value={speed}>{speed.toLocaleString("it-IT")}×</option>
                    ))}
                  </select>
                </div>
                <div className="toolbar-group toolbar-font" aria-label="Dimensione testo e accordi">
                  <span className="toolbar-label">Testo</span>
                  <button className="toolbar-square font-control" disabled={readerFontSize <= READER_FONT_MIN} onClick={() => changeReaderFontSize(readerFontSize - 1)} aria-label="Riduci dimensione testo">A−</button>
                  <strong className="toolbar-value font-size-value">{readerFontPercentage(readerFontSize)}%</strong>
                  <button className="toolbar-square font-control" disabled={readerFontSize >= READER_FONT_MAX} onClick={() => changeReaderFontSize(readerFontSize + 1)} aria-label="Aumenta dimensione testo">A+</button>
                  <button className="toolbar-action font-reset" disabled={readerFontSize === READER_FONT_DEFAULT} onClick={() => changeReaderFontSize(READER_FONT_DEFAULT)} aria-label="Reimposta dimensione testo al 100%">100%</button>
                </div>
                <div className="toolbar-group toolbar-export">
                  <button className="toolbar-action" onClick={shareSong} title="Condividi brano"><ShareIcon /><span>Condividi</span></button>
                  <button className="toolbar-action" onClick={() => window.print()} title="Stampa brano"><PrintIcon /><span>Stampa</span></button>
                  <button className="toolbar-action pdf-button" disabled={pdfState.status === "preparing"} onClick={handlePdf}>
                    <DownloadIcon /><span>{pdfState.status === "preparing" ? "Creo PDF…" : pdfState.status === "ready" ? "Salva PDF" : "PDF"}</span>
                  </button>
                </div>
              </div>
            ) : null}

            {isChordPage && (shareStatus || incomingShare) ? (
              <div className="pdf-status" role="status">
                {incomingShare ? <><span>Questo brano ha già modifiche su questo dispositivo. Vuoi sostituirle con quelle condivise?</span> <button type="button" onClick={() => applySharedSong(incomingShare)}>Importa accordi</button> <button type="button" onClick={() => { setIncomingShare(null); window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`); }}>Mantieni i miei</button></> : shareStatus}
                {shareLink ? <input aria-label="Link da condividere" readOnly value={shareLink} onFocus={(event) => event.target.select()} style={{ display: "block", width: "100%" }} /> : null}
              </div>
            ) : null}
            {isChordPage && (pdfState.message || pdfState.error) ? (
              <p className={`pdf-status${pdfState.error ? " is-error" : ""}`} role="status">{pdfState.error || pdfState.message}</p>
            ) : null}
            {page.status === "loading" ? (
              <div className="loading" role="status">
                <span className="loading-spinner" aria-hidden="true" />
                <span>Caricamento della pagina pulita…</span>
              </div>
            ) : null}
            {page.status === "searching" ? (
              <div className="loading" role="status">
                <span className="loading-spinner" aria-hidden="true" />
                <span>Ricerca in corso… Il primo risultato può richiedere alcuni secondi.</span>
              </div>
            ) : null}
            {page.status === "error" ? (
              <div className="error" role="alert">
                <p>{page.title}. Riprova tra poco.</p>
                <button type="button" className="retry-btn" onClick={() => setRequestVersion((v) => v + 1)}>
                  Riprova
                </button>
              </div>
            ) : null}
            {page.status === "search-error" ? (
              <div className="error" role="alert">
                <p>{page.title}. Premi Cerca per riprovare.</p>
                <button type="button" className="retry-btn" onClick={() => setRequestVersion((v) => v + 1)}>
                  Riprova ricerca
                </button>
              </div>
            ) : null}
            {page.status === "search-results" ? (
              <section className="search-results">
                <p className="eyebrow">Ricerca online</p>
                <h1>{page.title}</h1>
                {page.matches.length ? (
                  <ul>
                    {page.matches.map((item) => (
                      <li key={item.path}>
                        <button onClick={() => navigate(item.path)}>
                          <span>{item.title}</span>
                          {item.artist ? <small>{item.artist}</small> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p>Nessun brano trovato.</p>}
              </section>
            ) : null}
            {page.status === "local-search" ? (
              <section className="search-results local-results">
                <p className="eyebrow">Ricerca offline</p>
                <h1>{page.title}</h1>
                {page.notice ? <p className="search-notice">{page.notice}</p> : null}
                {page.matches.length ? (
                  <ul>
                    {page.matches.map((item) => (
                      <li key={item.path}><button onClick={() => navigate(item.path)}>{item.title}</button></li>
                    ))}
                  </ul>
                ) : <p>Nessun brano già salvato corrisponde alla ricerca.</p>}
              </section>
            ) : null}
            {page.status === "ready" ? (
              <article className="source-content" onClick={handleContentClick}>
                {visibleSongBlocks.map((block, index) => block.type === "music" ? (
                  <ChordSheet
                    block={(editedSong ?? page.song).musicBlocks[block.musicIndex]}
                    blockIndex={block.musicIndex}
                    fontSize={readerFontSize}
                    transpose={transpose}
                    onEdit={sourceSong ? openChordEditor : undefined}
                    key={`${path}-music-${block.musicIndex}`}
                  />
                ) : (
                  <div className="source-html-block" dangerouslySetInnerHTML={{ __html: block.html }} key={`html-${index}`} />
                ))}
              </article>
            ) : null}
          </section>
          {page.status === "ready" ? (
            <SongSavedLibrary currentPath={path} items={savedPages} onNavigate={navigate} />
          ) : null}
          {sourceSong && editingChord ? (
            <ChordEditor target={editingChord} options={editorOptions} transpose={transpose} onClose={closeChordEditor} />
          ) : null}
          {sourceSong && chordUndo ? (
            <div className="chord-undo">
              <span role="status">{chordUndo.replacement === null ? "Accordo rimosso" : "Accordo modificato"}</span>
              <button type="button" onClick={undoChordEdit}>Annulla</button>
              <button type="button" aria-label="Chiudi avviso" onClick={() => setChordUndo(null)}>×</button>
            </div>
          ) : null}
        </main>
      )}
    </div>
  );
}
