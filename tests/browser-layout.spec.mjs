import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const fixture = await readFile(new URL("./fixtures/song-layout.html", import.meta.url), "utf8");
const songPath = "/accordi/italiani/baglioni-claudio/solo-2/";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/page?**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ html: fixture }),
  }));
});

test("shows only the large search and locally saved songs on the home page", async ({ page }) => {
  const pageRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/page?")) pageRequests.push(request.url());
  });
  await page.addInitScript(() => {
    localStorage.setItem("accordi-clean:saved-pages", JSON.stringify([
      { path: "/accordi/italiani/baglioni-claudio/solo-2/", title: "Solo", artist: "Claudio Baglioni", transpose: 2, fontSize: 18, savedAt: 2 },
      { path: "/accordi/italiani/giorgia/girasole/", title: "Girasole", artist: "Giorgia", transpose: -1, fontSize: 15, savedAt: 1 },
    ]));
  });

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Cerca un brano o un artista" })).toBeVisible();
  await expect(page.locator(".home-search input")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Brani salvati" })).toBeVisible();
  await expect(page.locator(".home-saved-list .saved-item-link")).toHaveCount(2);
  await expect(page.getByText("Claudio Baglioni")).toBeVisible();
  await expect(page.locator(".home-saved-list")).toContainText("Trasposizione +2");
  await expect(page.locator(".home-saved-list")).toContainText("Testo 113%");
  await expect(page.locator(".site-nav")).toHaveCount(0);
  await expect(page.locator(".side-panel")).toHaveCount(0);
  await expect(page.getByText("Videolezioni")).toHaveCount(0);
  expect(pageRequests).toHaveLength(0);
});

test("keeps only a compact search above the focused song reader", async ({ page }) => {
  await page.goto(songPath);

  await expect(page.locator("header .search")).toBeVisible();
  await expect(page.locator(".reader-panel")).toBeVisible();
  await expect(page.locator(".site-nav")).toHaveCount(0);
  await expect(page.locator(".side-panel")).toHaveCount(0);
});

test("replaces trailing source descriptions with the saved-song list", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("accordi-clean:saved-pages", JSON.stringify([
      { path: "/accordi/italiani/giorgia/girasole/", title: "Girasole", artist: "Giorgia", transpose: -2, fontSize: 19, savedAt: 1 },
    ]));
  });
  await page.goto(songPath);

  await expect(page.locator(".source-content #credits")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "I miei brani" })).toBeVisible();
  await expect(page.locator(".song-saved-list li")).toHaveCount(2);
  await expect(page.locator(".song-saved-list")).toContainText("Solo");
  await expect(page.locator(".song-saved-list")).toContainText("Girasole");
  await expect(page.locator(".song-saved-list")).toContainText("Trasposizione -2");
  await expect(page.locator(".song-saved-list")).toContainText("Testo 119%");
  await expect(page.locator(".song-saved-list")).toContainText("Giorgia");
});

for (const width of [320, 390, 760, 768, 1024, 1280]) {
  test(`keeps chord rows aligned inside one horizontal scroller at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(songPath);
    await expect(page.locator(".chord-sheet")).toBeVisible();

    const layout = await page.evaluate(() => {
      const scroller = document.querySelector(".chord-sheet-scroll");
      const segments = [...document.querySelectorAll(".music-segment")];
      const alignedSegments = segments.every((segment) => {
        const chord = segment.querySelector(".music-chord").getBoundingClientRect();
        const lyric = segment.querySelector(".music-lyric").getBoundingClientRect();
        return Math.abs(chord.left - lyric.left) < 1;
      });
      const pairTracksStayOnOneLine = [...document.querySelectorAll(".music-pair-track")].every((track) => {
        const tops = [...track.children].map((child) => child.getBoundingClientRect().top);
        return getComputedStyle(track).flexWrap === "nowrap" && tops.every((top) => Math.abs(top - tops[0]) < 1);
      });
      const progressionsStayOnOneLine = [...document.querySelectorAll(".music-progression")]
        .every((row) => getComputedStyle(row).flexWrap === "nowrap");
      const adjacentPair = [...document.querySelectorAll(".music-pair-row")]
        .find((row) => row.nextElementSibling?.classList.contains("music-pair-row"));
      const nextPair = adjacentPair?.nextElementSibling;
      const fontSize = Number.parseFloat(getComputedStyle(document.querySelector(".chord-sheet-content")).fontSize);
      scroller.scrollLeft = 60;
      return {
        viewport: innerWidth,
        bodyScrollWidth: document.body.scrollWidth,
        alignedSegments,
        pairTracksStayOnOneLine,
        progressionsStayOnOneLine,
        sheetOverflows: scroller.scrollWidth > scroller.clientWidth,
        sheetCanScroll: scroller.scrollLeft > 0,
        sheetWidthRatio: scroller.clientWidth / innerWidth,
        sheetFontSize: fontSize,
        sheetBorderLeft: getComputedStyle(document.querySelector(".chord-sheet")).borderLeftWidth,
        sheetBackground: getComputedStyle(document.querySelector(".chord-sheet")).backgroundColor,
        verseGap: adjacentPair && nextPair
          ? nextPair.getBoundingClientRect().top - adjacentPair.getBoundingClientRect().bottom
          : 0,
        blankHeight: document.querySelector(".music-blank")?.getBoundingClientRect().height || 0,
        rowOwnsOverflow: [...document.querySelectorAll(".music-row")]
          .some((row) => ["auto", "scroll"].includes(getComputedStyle(row).overflowX)),
      };
    });

    expect(layout.bodyScrollWidth).toBeLessThanOrEqual(layout.viewport);
    expect(layout.alignedSegments).toBe(true);
    expect(layout.pairTracksStayOnOneLine).toBe(true);
    expect(layout.progressionsStayOnOneLine).toBe(true);
    expect(layout.rowOwnsOverflow).toBe(false);
    expect(layout.sheetBorderLeft).toBe("0px");
    expect(layout.sheetBackground).toBe("rgba(0, 0, 0, 0)");
    expect(layout.verseGap).toBeGreaterThanOrEqual(layout.sheetFontSize * .35);
    expect(layout.blankHeight).toBeGreaterThanOrEqual(layout.sheetFontSize * .85);
    if (width <= 760) {
      expect(layout.sheetOverflows).toBe(true);
      expect(layout.sheetCanScroll).toBe(true);
      expect(layout.sheetWidthRatio).toBeGreaterThan(.9);
      await expect(page.locator(".chord-scroll-hint")).toBeVisible();
    }
    expect(layout.sheetFontSize).toBe(width <= 390 ? 14 : 16);
  });
}

test("uses a compact phone scale while keeping the same percentage controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(songPath);
  const content = page.locator(".chord-sheet-content");
  await expect(page.locator(".font-size-value")).toHaveText("100%");
  await expect(content).toHaveCSS("font-size", "14px");

  for (let step = 0; step < 6; step += 1) await page.getByRole("button", { name: "Aumenta dimensione testo" }).click();
  await expect(page.locator(".font-size-value")).toHaveText("138%");
  await expect(content).toHaveCSS("font-size", "20px");
});

test("resizes chord text within bounds and persists it only for the current song", async ({ page }) => {
  await page.goto(songPath);
  const content = page.locator(".chord-sheet-content");
  const value = page.locator(".font-size-value");

  await expect(value).toHaveText("100%");
  await expect(content).toHaveCSS("font-size", "16px");

  for (let step = 0; step < 4; step += 1) await page.getByRole("button", { name: "Riduci dimensione testo" }).click();
  await expect(value).toHaveText("75%");
  await expect(content).toHaveCSS("font-size", "12px");
  await expect(page.getByRole("button", { name: "Riduci dimensione testo" })).toBeDisabled();

  for (let step = 0; step < 10; step += 1) await page.getByRole("button", { name: "Aumenta dimensione testo" }).click();
  await expect(value).toHaveText("138%");
  await expect(content).toHaveCSS("font-size", "22px");
  await expect(page.getByRole("button", { name: "Aumenta dimensione testo" })).toBeDisabled();
  await page.getByRole("button", { name: "Alza di un semitono" }).click();
  const enlargedLayout = await page.evaluate(() => ({
    bodyFits: document.body.scrollWidth <= innerWidth,
    segmentsAlign: [...document.querySelectorAll(".music-segment")].every((segment) => {
      const chord = segment.querySelector(".music-chord").getBoundingClientRect();
      const lyric = segment.querySelector(".music-lyric").getBoundingClientRect();
      return Math.abs(chord.left - lyric.left) < 1;
    }),
    pairTracksStayOnOneLine: [...document.querySelectorAll(".music-pair-track")]
      .every((track) => getComputedStyle(track).flexWrap === "nowrap"),
  }));
  expect(enlargedLayout).toEqual({ bodyFits: true, segmentsAlign: true, pairTracksStayOnOneLine: true });

  await page.getByRole("button", { name: "Reimposta dimensione testo al 100%" }).click();
  await expect(value).toHaveText("100%");
  await page.getByRole("button", { name: "Riduci dimensione testo" }).click();
  await page.reload();
  await expect(page.locator(".font-size-value")).toHaveText("94%");
  await expect(page.locator(".chord-sheet-content")).toHaveCSS("font-size", "15px");
  await page.goto("/accordi/test/secondo-brano/");
  await expect(page.locator(".font-size-value")).toHaveText("100%");
  await expect(page.locator(".chord-sheet-content")).toHaveCSS("font-size", "16px");
  await page.goto(songPath);
  await expect(page.locator(".font-size-value")).toHaveText("94%");
  await expect(page.locator(".chord-sheet-content")).toHaveCSS("font-size", "15px");
});

test("transposes flats, slash basses and enforces the selected range", async ({ page }) => {
  await page.goto(songPath);
  const chords = page.locator(".music-chord:not(.is-empty)");
  await expect(chords.filter({ hasText: /^LAb$/ })).toHaveCount(2);
  await expect(chords.filter({ hasText: /^MIb$/ })).toHaveCount(1);

  await page.getByRole("button", { name: "Alza di un semitono" }).click();
  const transposed = await chords.allTextContents();
  expect(transposed).toContain("LA");
  expect(transposed).toContain("MI");
  expect(transposed).toContain("REb/LAb");

  await page.getByRole("button", { name: "Reimposta trasposizione", exact: true }).click();
  for (let step = 0; step < 6; step += 1) await page.getByRole("button", { name: "Abbassa di un semitono" }).click();
  await expect(page.locator(".transpose-value")).toHaveText("-6");
  await expect(page.getByRole("button", { name: "Abbassa di un semitono" })).toBeDisabled();
  await page.reload();
  await expect(page.locator(".transpose-value")).toHaveText("-6");
  await page.goto("/accordi/test/secondo-brano/");
  await expect(page.locator(".transpose-value")).toHaveText("0");
  await page.goto(songPath);
  await expect(page.locator(".transpose-value")).toHaveText("-6");
});

test("keeps notes per song beneath the title and prints the current note as text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto(songPath);
  const note = page.getByRole("textbox", { name: "Nota del brano" });
  const noteText = "Capotasto al 2° tasto\nRipeti il ritornello";
  await expect(note).toBeVisible();
  const ordered = await note.evaluate((field) => {
    const heading = document.querySelector(".song-heading").getBoundingClientRect();
    const toolbar = document.querySelector(".music-toolbar").getBoundingClientRect();
    const bounds = field.getBoundingClientRect();
    return heading.bottom <= bounds.top && bounds.bottom <= toolbar.top;
  });
  expect(ordered).toBe(true);
  await page.getByRole("button", { name: "Auto-scroll", exact: true }).click();
  await note.fill(noteText);
  await expect(page.getByRole("button", { name: "Auto-scroll", exact: true })).toBeVisible();
  await page.reload();
  await expect(note).toHaveValue(noteText);
  await page.goto("/accordi/test/secondo-brano/");
  await expect(note).toHaveValue("");
  await page.goto(songPath);
  await expect(note).toHaveValue(noteText);

  await page.emulateMedia({ media: "print" });
  await expect(note).toBeHidden();
  await expect(page.locator(".song-note-print")).toHaveText(`Nota del brano\n${noteText}`);
  await expect(page.locator(".song-note-print")).toBeVisible();
});

test("centers the chord editor and aligns its controls on phones, tablets, and desktop", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(songPath);
  await page.getByRole("button", { name: "Modifica accordo REm7/4", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Modifica accordo" });
  await expect(dialog).toBeVisible();

  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    const layout = await dialog.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const dropdown = element.querySelector("select").getBoundingClientRect();
      const annotation = element.querySelector("input").getBoundingClientRect();
      const save = element.querySelector("button[type='submit']").getBoundingClientRect();
      const [remove, cancel] = [...element.querySelectorAll("button[type='button']")].map((button) => button.getBoundingClientRect());
      const aligned = (first, second) => Math.abs(first - second) < 1;
      return {
        horizontalOffset: Math.abs(2 * bounds.left + bounds.width - innerWidth),
        verticalOffset: Math.abs(2 * bounds.top + bounds.height - innerHeight),
        hasGutter: bounds.left >= 16 && innerWidth - bounds.right >= 16,
        controlsAligned: [dropdown, annotation].every((field) => aligned(field.left, save.left) && aligned(field.right, save.right))
          && aligned(remove.left, save.left) && aligned(cancel.right, save.right) && aligned(remove.top, cancel.top),
        hasHorizontalOverflow: element.scrollWidth > element.clientWidth,
      };
    });
    expect(layout.horizontalOffset).toBeLessThanOrEqual(2);
    expect(layout.verticalOffset).toBeLessThanOrEqual(2);
    expect(layout.hasGutter).toBe(true);
    expect(layout.controlsAligned).toBe(true);
    expect(layout.hasHorizontalOverflow).toBe(false);
  }
});

test("edits one chord at a time, follows transposition, and supports removal and undo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 750 });
  await page.goto(songPath);
  const firstProgression = page.locator(".music-progression").first();
  const original = firstProgression.getByRole("button", { name: "Modifica accordo DO", exact: true });
  const dialog = page.getByRole("dialog", { name: "Modifica accordo" });
  const picker = dialog.getByRole("combobox", { name: "Sostituisci con" });
  const save = dialog.getByRole("button", { name: "Salva" });
  const remove = dialog.getByRole("button", { name: "Rimuovi accordo" });

  await original.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(picker).toBeFocused();
  await expect(picker).toHaveValue("DO");
  await expect(save).toBeDisabled();
  await expect(remove).toBeVisible();
  const labels = await picker.locator("option:not([disabled])").allTextContents();
  expect(labels).toContain("REm7/4");
  expect(labels).toContain("DOm");
  expect(labels).toContain("DO7+");
  expect(labels).toEqual([...labels].sort(new Intl.Collator("it", { numeric: true }).compare));
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(original).toBeFocused();

  await page.getByRole("button", { name: "Alza di un semitono" }).click();
  await firstProgression.getByRole("button", { name: "Modifica accordo REb", exact: true }).click();
  await picker.selectOption({ label: "SI" });
  await save.click();
  await expect(firstProgression.getByRole("button", { name: "Modifica accordo SI", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reimposta trasposizione", exact: true }).click();
  await expect(firstProgression.getByRole("button", { name: "Modifica accordo SIb", exact: true })).toBeVisible();

  const firstPair = page.locator(".music-pair-row").first();
  const repeated = firstPair.getByRole("button", { name: "Modifica accordo DO", exact: true });
  await repeated.click();
  await remove.click();
  await expect(repeated).toHaveCount(0);
  await expect(firstPair.locator(".music-lyric").first()).toContainText("Lascia che");
  await page.locator(".chord-undo").getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(repeated).toBeVisible();

  await repeated.click();
  await remove.click();
  await expect(repeated).toHaveCount(0);
  await page.reload();
  await expect(firstProgression.getByRole("button", { name: "Modifica accordo SIb", exact: true })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(repeated).toHaveCount(0);
  await expect(firstPair.locator(".music-lyric").first()).toContainText("Lascia che");
});

test("annotates individual chords across reload, transposition, undo, and print", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(songPath);
  const progression = page.locator(".music-progression").first();
  const dialog = page.getByRole("dialog", { name: "Modifica accordo" });
  const picker = dialog.getByRole("combobox", { name: "Sostituisci con" });
  const note = dialog.getByRole("textbox", { name: "Nota sull’accordo" });
  const save = dialog.getByRole("button", { name: "Salva" });
  const undo = page.locator(".chord-undo").getByRole("button", { name: "Annulla", exact: true });

  await progression.getByRole("button", { name: "Modifica accordo FA", exact: true }).click();
  await expect(picker).toHaveValue("FA");
  await expect(dialog).toHaveCSS("transition-property", "none");
  await note.fill("  x2  ");
  await expect(dialog.locator(".chord-editor-preview strong")).toHaveText("FA - x2");
  await picker.selectOption("FA7+");
  await expect(dialog.locator(".chord-editor-preview strong")).toHaveText("FA7+ - x2");
  await save.click();

  const annotated = progression.getByRole("button", { name: "Modifica accordo FA7+ - x2", exact: true });
  await expect(annotated).toBeFocused();
  await page.reload();
  await expect(annotated).toBeVisible();
  await page.getByRole("button", { name: "Alza di un semitono" }).click();
  const transposed = progression.getByRole("button", { name: "Modifica accordo SOLb7+ - x2", exact: true });
  await transposed.click();
  await expect(picker).toHaveValue("FA7+");
  await expect(note).toHaveValue("x2");
  await note.fill("");
  await save.click();
  await expect(transposed).toHaveCount(0);
  await undo.click();
  await expect(transposed).toBeVisible();
  await transposed.click();
  await dialog.getByRole("button", { name: "Rimuovi accordo" }).click();
  await expect(transposed).toHaveCount(0);
  await undo.click();
  await expect(transposed).toBeVisible();

  await page.getByRole("button", { name: "Reimposta trasposizione", exact: true }).click();
  const pair = page.locator(".music-pair-row").first();
  const lyricChord = pair.getByRole("button", { name: "Modifica accordo DO", exact: true });
  const longNote = "Più piano, poi ripeti al segno. ".repeat(5).trim();
  await lyricChord.click();
  await note.fill(longNote);
  await save.click();
  await expect(pair.locator(".is-annotated")).toHaveText(`DO - ${longNote}`);
  const lyricTops = await pair.locator(".music-lyric").evaluateAll((lyrics) => lyrics.map((lyric) => lyric.getBoundingClientRect().top));
  expect(new Set(lyricTops).size).toBe(1);
  await expect(pair.locator(".music-lyric").first()).toContainText("Lascia che");

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF", exact: true }).click();
  const bytes = await readFile(await (await downloadPromise).path());
  expect(bytes.subarray(0, 4).toString()).toBe("%PDF");
  await page.emulateMedia({ media: "print" });
  await expect(pair.locator(".is-annotated")).toHaveText(`DO - ${longNote}`);
  await expect(annotated).toBeVisible();
  await expect(dialog).toBeHidden();
});

test("downloads valid PDFs at zero, positive and negative transpositions", async ({ page }) => {
  for (const scenario of [
    { delta: 0, filename: "claudio-baglioni-solo-trasposizione-0.pdf" },
    { delta: 1, filename: "claudio-baglioni-solo-trasposizione-+1.pdf" },
    { delta: -6, filename: "claudio-baglioni-solo-trasposizione--6.pdf" },
  ]) {
    await page.goto(songPath);
    const resetTranspose = page.getByRole("button", { name: "Reimposta trasposizione", exact: true });
    if (await resetTranspose.isEnabled()) await resetTranspose.click();
    const buttonName = scenario.delta < 0 ? "Abbassa di un semitono" : "Alza di un semitono";
    for (let step = 0; step < Math.abs(scenario.delta); step += 1) {
      await page.getByRole("button", { name: buttonName }).click();
    }
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(scenario.filename);
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 4).toString()).toBe("%PDF");
    await expect(page.locator(".pdf-status")).toContainText("Download");
  }
});

function searchFixture(term) {
  return `<main id="content">${[1, 2, 3].map((n) => `<div class="risultati"><a href="/accordi/test/${term.toLowerCase()}-${n}/">${term} ${n}<span class="tags-search">Artista</span></a></div>`).join("")}</main>`;
}

test("header suggestions stay in separate rows and support keyboard selection", async ({ page }) => {
  await page.route("**/api/page?**", (route) => {
    const path = new URL(route.request().url()).searchParams.get("path");
    return route.fulfill({ contentType: "application/json", body: JSON.stringify({ html: path.startsWith('/?s=') ? searchFixture('Solo') : fixture }) });
  });
  await page.goto(songPath);
  const input = page.getByRole("combobox", { name: "Cerca una canzone o un artista" });
  await input.fill("Solo");
  await expect(page.locator('.live-search-item')).toHaveCount(4);
  const rows = await page.locator('.live-search-item').evaluateAll((items) => items.map((el) => ({ y: el.getBoundingClientRect().top, h: el.getBoundingClientRect().height, position: getComputedStyle(el).position })));
  expect(rows.every((row, index) => row.position !== 'absolute' && (!index || row.y >= rows[index - 1].y + rows[index - 1].h))).toBe(true);
  await input.press('ArrowDown');
  const selectedId = await input.getAttribute('aria-activedescendant');
  expect(selectedId).toBeTruthy();
  await expect(page.locator(`[id="${selectedId}"]`)).toHaveAttribute('aria-selected', 'true');
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(page).toHaveURL(/solo-1/);
});

test("failed suggestions are distinguished from an empty search and can recover", async ({ page }) => {
  await page.route("**/api/page?**", (route) => route.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"Origine non disponibile"}' }));
  await page.goto('/');
  await page.getByRole('combobox').fill('Errore');
  await expect(page.getByText(/Suggerimenti online non disponibili/)).toBeVisible();
  await expect(page.getByText(/Nessun brano trovato/)).toHaveCount(0);
  await page.route("**/api/page?**", (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ html: searchFixture('Nuovo') }) }));
  await page.getByRole('combobox').fill('Nuovo');
  await expect(page.getByRole('option')).toHaveCount(3);
});

test("new queries clear previous suggestions while the next request is pending", async ({ page }) => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/page?**', async (route) => {
    const query = new URL(new URL(route.request().url()).searchParams.get('path'), 'https://source.test').searchParams.get('s');
    if (query === 'Secondo') await pending;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ html: searchFixture(query) }) }).catch(() => {});
  });
  await page.goto('/');
  const input = page.getByRole('combobox');
  await input.fill('Primo');
  await expect(page.getByRole('option')).toHaveCount(3);
  await input.fill('Secondo');
  await expect(page.getByRole('option')).toHaveCount(0);
  await input.fill('Terzo');
  release();
  await expect(page.getByRole('option')).toHaveCount(3);
  await expect(page.getByRole('listbox')).toContainText('Terzo');
  await expect(page.getByRole('listbox')).not.toContainText('Secondo');
});

for (const theme of ['light', 'dark']) {
  test(`sticky reader tools have opaque backgrounds in ${theme} mode`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem('accordi-clean:theme', theme), theme);
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto(songPath);
    await expect(page.locator('.chord-sheet')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect.poll(() => page.locator('.music-toolbar').evaluate((el) => Math.abs(el.getBoundingClientRect().top - document.querySelector('.site-header').getBoundingClientRect().bottom))).toBeLessThanOrEqual(1);
    for (const selector of ['.site-header', '.music-toolbar']) {
      const bg = await page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toMatch(/^rgb\(/);
    }
  });
}

test("saved content opens before the network and updates only on request", async ({ page }) => {
  const requestUrl = `/api/page?path=${encodeURIComponent(songPath)}`;
  await page.addInitScript(async ({ requestUrl, fixture }) => {
    const cache = await caches.open('accordi-pages-v1');
    await cache.put(requestUrl, new Response(JSON.stringify({ html: fixture }), { headers: { 'content-type': 'application/json' } }));
  }, { requestUrl, fixture });
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/page?**', async (route) => {
    await pending;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ html: fixture.replaceAll('Solo', 'Versione nuova') }) }).catch(() => {});
  });
  await page.goto(songPath);
  await expect(page.getByRole('heading', { name: 'Solo', exact: true })).toBeVisible();
  await expect(page.getByText(/Copia salvata/)).toBeVisible();
  const firstChord = page.locator('.music-progression').first().getByRole('button', { name: 'Modifica accordo FA', exact: true });
  await firstChord.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Rimuovi accordo' }).click();
  await expect(firstChord).toHaveCount(0);
  await page.getByRole('button', { name: 'Alza di un semitono' }).click();
  release();
  await expect(page.getByRole('button', { name: 'Mostra aggiornamento' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Solo', exact: true })).toBeVisible();
  await expect(page.locator('.transpose-value')).toHaveText('+1');
  await page.getByRole('button', { name: 'Mostra aggiornamento' }).click();
  await expect(page.getByRole('heading', { name: 'Versione nuova', exact: true })).toBeVisible();
  await expect(page.locator('.transpose-value')).toHaveText('+1');
  await expect(page.locator('.music-progression').first().getByRole('button', { name: 'Modifica accordo REb', exact: true })).toBeVisible();
  await expect(page.locator('.music-progression').first().getByRole('button', { name: 'Modifica accordo SOLb', exact: true })).toHaveCount(0);
});

test("preserves the note and skips old chord edits after the source music changes", async ({ page }) => {
  let html = fixture;
  await page.route("**/api/page?**", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ html }) }));
  await page.goto(songPath);
  const note = page.getByRole("textbox", { name: "Nota del brano" });
  const firstProgression = page.locator(".music-progression").first();
  await note.fill("Rallenta nel finale");
  await firstProgression.getByRole("button", { name: "Modifica accordo FA", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rimuovi accordo" }).click();
  await expect(firstProgression.getByRole("button", { name: "Modifica accordo FA", exact: true })).toHaveCount(0);

  html = fixture.replace("FA  DO  LAb", "SIm  DO  LAb");
  await page.getByRole("button", { name: "Torna alla home" }).click();
  await page.locator(".home-saved-list .saved-item-link").click();
  const apply = page.getByRole("button", { name: "Mostra aggiornamento" });
  await expect(apply).toBeVisible();
  await expect(firstProgression.getByRole("button", { name: "Modifica accordo SIm", exact: true })).toHaveCount(0);
  await apply.click();
  await expect(firstProgression.getByRole("button", { name: "Modifica accordo SIm", exact: true })).toBeVisible();
  await expect(note).toHaveValue("Rallenta nel finale");
  await expect(page.getByText(/accordi personalizzati sono salvati per una versione precedente/)).toBeVisible();
});

test("navigation during loading cannot replace the home with an old response", async ({ page }) => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/page?**', async (route) => {
    await pending;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ html: fixture }) }).catch(() => {});
  });
  await page.goto(songPath);
  await page.getByRole('button', { name: 'Torna alla home' }).click();
  release();
  await expect(page.getByRole('heading', { name: 'Cerca un brano o un artista' })).toBeVisible();
  await expect(page.locator('.chord-sheet')).toHaveCount(0);
});

test('wake lock is reacquired when the song becomes visible and released on navigation', async ({ page }) => {
  await page.addInitScript(() => {
    window.testVisibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.testVisibility });
    window.testWakeLocks = [];
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      request: async () => {
        const sentinel = new EventTarget();
        sentinel.released = false;
        sentinel.release = async () => { sentinel.released = true; sentinel.dispatchEvent(new Event('release')); };
        window.testWakeLocks.push(sentinel);
        return sentinel;
      },
    } });
  });
  await page.goto(songPath);
  await expect(page.getByText('Schermo Attivo', { exact: true })).toBeVisible();
  await page.evaluate(async () => {
    window.testVisibility = 'hidden';
    await window.testWakeLocks[0].release();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByText('Schermo Attivo', { exact: true })).toHaveCount(0);
  await page.evaluate(() => { window.testVisibility = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.getByText('Schermo Attivo', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.testWakeLocks.length)).toBe(2);
  await page.getByRole('button', { name: 'Torna alla home' }).click();
  await expect.poll(() => page.evaluate(() => window.testWakeLocks.every((lock) => lock.released))).toBe(true);
});

test('native print hides controls and exports the complete long sheet in both themes', async ({ page }) => {
  const longFixture = fixture.replace('Intro:', 'Intro:\n' + 'DO                 SOL\nUna riga dello spartito da stampare\n\n'.repeat(50));
  await page.route('**/api/page?**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ html: longFixture }) }));
  await page.goto(songPath);
  await expect(page.locator('.chord-sheet')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  for (const selector of ['.site-header', '.music-toolbar', '.song-saved-library', '.reader-cache-status']) {
    await expect(page.locator(selector)).toBeHidden();
  }
  const { PDFDocument } = await import('pdf-lib');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), theme);
    await expect(page.locator('.music-lyric').first()).toHaveCSS('color', 'rgb(0, 0, 0)');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await expect(page.locator('.reader-panel')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('.chord-sheet')).toHaveCSS('break-inside', 'auto');
    const bytes = await page.pdf({ path: `/tmp/accordi-print-${theme}.pdf`, format: 'A4', printBackground: true });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(2);
  }
});

test('production service worker preserves saved reading and first PDF generation offline', async ({ browser }) => {
  const { createServer } = await import('node:http');
  const { stat } = await import('node:fs/promises');
  const { default: path } = await import('node:path');
  const root = path.resolve('dist/client');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png' };
  let backendUnavailable = false;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/api/page') {
      response.writeHead(backendUnavailable ? 502 : 200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=0, s-maxage=604800' });
      response.end(JSON.stringify(backendUnavailable ? { error: 'Origine non disponibile' } : { html: fixture }));
      return;
    }
    let file = path.join(root, url.pathname);
    try { if (!(await stat(file)).isFile()) throw Error(); }
    catch { file = path.join(root, 'index.html'); }
    response.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
    response.end(await readFile(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    const page = await context.newPage();
    const url = `http://127.0.0.1:${server.address().port}${songPath}`;
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Solo', exact: true })).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    });
    backendUnavailable = true;
    await page.reload();
    await expect(page.getByText('Copia salvata · Aggiornamento online non disponibile.', { exact: true })).toBeVisible();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await page.reload();
    await expect(page.getByText('Copia salvata · Aggiornamento online non disponibile.', { exact: true })).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Solo', exact: true })).toBeVisible();
    await expect(page.getByText('Copia salvata · Aggiornamento online non disponibile.', { exact: true })).toBeVisible();
    const note = page.getByRole('textbox', { name: 'Nota del brano' });
    await note.fill('Rallenta nel finale\nControlla il MI♭');
    const firstChord = page.locator('.music-progression').first().getByRole('button', { name: 'Modifica accordo FA', exact: true });
    await firstChord.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Rimuovi accordo' }).click();
    await expect(firstChord).toHaveCount(0);
    await page.reload();
    await expect(note).toHaveValue('Rallenta nel finale\nControlla il MI♭');
    await expect(page.locator('.music-progression').first().getByRole('button', { name: 'Modifica accordo DO', exact: true })).toBeVisible();
    await expect(firstChord).toHaveCount(0);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'PDF', exact: true }).click();
    const download = await downloadPromise;
    const bytes = await readFile(await download.path());
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
    const { PDFDocument, PDFName } = await import('pdf-lib');
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPage(0).node.Resources().has(PDFName.of('XObject'))).toBe(true);
  } finally {
    await context.close();
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
});

test('every autoscroll speed can be preset and advances at the live reading pace', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 400 });
  await page.goto(songPath);
  await expect(page.locator('.chord-sheet')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const time = new Date('2026-10-25T12:00:00Z');
  await page.clock.install({ time });
  await page.clock.pauseAt(time);
  for (const [speed, expectedPixels] of [[0.5, 12.5], [0.75, 18.75], [1, 25], [1.25, 31.25], [1.5, 37.5], [2, 50], [3, 75]]) {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.getByLabel('Velocità autoscroll').selectOption(String(speed));
    await page.getByRole('button', { name: 'Auto-scroll', exact: true }).click();
    const start = await page.evaluate(() => window.scrollY);
    await page.clock.runFor(4000);
    const distance = await page.evaluate(() => window.scrollY) - start;
    expect(distance, `distance at ${speed}x`).toBeGreaterThanOrEqual(expectedPixels - 1);
    expect(distance, `distance at ${speed}x`).toBeLessThanOrEqual(expectedPixels + 1);
    await page.getByRole('button', { name: 'Ferma', exact: true }).click();
    const stoppedAt = await page.evaluate(() => window.scrollY);
    await page.clock.runFor(1000);
    expect(await page.evaluate(() => window.scrollY)).toBe(stoppedAt);
  }
});
