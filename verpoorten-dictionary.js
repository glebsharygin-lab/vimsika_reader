(() => {
  "use strict";

  const moduleBase = document.currentScript.src;
  const edition = "strasbourg-2025-dbb7c185";
  const pageSize = 40;
  let entries = [];
  let byKey = new Map();
  let busy = false;
  let configured = false;
  let dialog, query, scope, results, article, status, pager, fileInput;
  let matches = [], offset = 0, selected = null;

  function database() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("vimsika-verpoorten", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("books");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function cachedBook(value) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction("books", value ? "readwrite" : "readonly");
        const store = transaction.objectStore("books");
        const request = value ? store.put(value, edition) : store.get(edition);
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }

  function headwordKey(headword) {
    return verpoortenKey(headword.split(/[/,;]|\s+cf\.|\s+\(cf\.|\s+\(ex\.\)/iu)[0]);
  }

  function install(book) {
    entries = book.map((entry, id) => ({
      ...entry,
      id,
      key: headwordKey(entry.headword),
      searchableHeadword: foldAnalysisText(entry.headword),
      searchableText: foldAnalysisText(entry.text.replace(/\s+/gu, " ")),
      joinedText: /[‐-]\n/u.test(entry.text)
        ? foldAnalysisText(entry.text.replace(/[‐-]\n(?=\p{Ll})/gu, "").replace(/\s+/gu, " "))
        : "",
    }));
    byKey = new Map();
    for (const entry of entries) {
      if (!byKey.has(entry.key)) byKey.set(entry.key, []);
      byKey.get(entry.key).push(entry);
    }
  }

  const restoration = cachedBook().then((book) => {
    if (Array.isArray(book) && book.length) install(book);
  }).catch(() => {});

  function updateStatus(message) {
    if (status) status.textContent = message;
  }

  async function loadPdf(source) {
    if (busy) return;
    busy = true;
    updateStatus("Checking the Strasbourg edition…");
    let task;
    try {
      const { readVerpoorten, EDITION_SHA256 } = await import(new URL("verpoorten-parser.mjs?v=1", moduleBase));
      const bytes = await source();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2,"0")).join("");
      if (hash !== EDITION_SHA256) {
        throw Error("Choose the University of Strasbourg’s complete 2025 PDF (digital ISBN 978-2-494259-55-3).");
      }

      const library = await import(new URL("vendor/pdfjs-5.6.205.mjs", moduleBase));
      library.GlobalWorkerOptions.workerSrc = new URL("vendor/pdfjs-worker-5.6.205.mjs", moduleBase).href;
      task = library.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: false, verbosity: 0 });
      const pdf = await task.promise;
      const book = await readVerpoorten(pdf, (done, total) => {
        updateStatus("Importing dictionary pages " + done + " of " + total + "…");
      });
      install(book);
      search();
      try {
        await cachedBook(book);
        updateStatus(entries.length.toLocaleString() + " dictionary entries available on this device.");
      } catch {
        updateStatus(entries.length.toLocaleString() + " dictionary entries available for this session.");
      }
    } catch (error) {
      updateStatus(error.message || "The dictionary import failed.");
    } finally {
      try {
        await task?.destroy();
      } finally {
        busy = false;
      }
    }
  }

  function configuredSource() {
    const url = document.documentElement.dataset.verpoortenSource;
    if (!url) return null;
    try {
      const target = new URL(url, document.baseURI);
      return ["https:", "http:"].includes(target.protocol) && target.origin === location.origin
        ? target : null;
    } catch {
      return null;
    }
  }

  function useConfiguredSource() {
    if (entries.length || busy || configured) return;
    const source = configuredSource();
    if (!source) return;
    configured = true;
    void loadPdf(async () => {
      const response = await fetch(source, { credentials: "same-origin" });
      if (!response.ok) throw Error("The configured dictionary PDF could not be opened.");
      return response.arrayBuffer();
    });
  }

  function exact(forms) {
    for (const form of forms) {
      const found = byKey.get(verpoortenKey(form));
      if (found) return found;
    }
    return [];
  }

  function entryLink(entry) {
    const label = entry.headword;
    return '<button type="button" class="dictionary-entry-link" data-verpoorten-entry="' +
      entry.id + '">' + escapeHtml(label) + '</button>';
  }

  function opener(term, label) {
    return '<button type="button" class="dictionary-entry-link" data-verpoorten-open="' +
      analysisAttribute(term || "") + '">' + escapeHtml(label) + '</button>';
  }

  function find(raw, includeDefinitions = false) {
    const text = foldAnalysisText(transliterateDevanagari(raw)).replace(/\s+/gu, " ");
    if (!text) return entries;
    const exactKey = verpoortenKey(raw);
    const key = foldAnalysisText(exactKey);
    const exact = [], headwords = [], bodies = [];
    for (const entry of entries) {
      if (entry.key === exactKey) exact.push(entry);
      else if (entry.searchableHeadword.includes(text) || (key && foldAnalysisText(entry.key).startsWith(key))) {
        headwords.push(entry);
      } else if (includeDefinitions && (entry.searchableText.includes(text) || entry.joinedText.includes(text))) {
        bodies.push(entry);
      }
    }
    return [...exact, ...headwords, ...bodies];
  }

  function search(preferredId) {
    if (!dialog) return;
    matches = find(query.value.trim(), scope.value === "all");
    selected = matches.find((entry) => entry.id === preferredId) || matches[0] || null;
    offset = selected ? Math.floor(matches.indexOf(selected) / pageSize) * pageSize : 0;
    drawResults();
  }

  function drawEntry() {
    if (!selected) {
      article.innerHTML = entries.length ? "<p>No matching entries.</p>" : "<p>Choose the complete publisher PDF to load the dictionary.</p>";
      return;
    }
    const { headword, text, page, endPage } = selected;
    const printed = page === endPage ? String(page - 5) : (page - 5) + "–" + (endPage - 5);
    article.innerHTML = '<header><h3 lang="sa-Latn">' + escapeHtml(headword) + '</h3>' +
      '<a href="' + VERPOORTEN_PDF_URL + '#page=' + page + '" target="_blank" rel="noopener">Printed p. ' + printed + '</a></header>' +
      (text ? '<div class="dictionary-definition">' + escapeHtml(text) + '</div>' : "");
    article.scrollTop = 0;
  }

  function drawResults() {
    if (!dialog) return;
    results.replaceChildren();
    for (const entry of matches.slice(offset, offset + pageSize)) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.entryIndex = entry.id;
      button.setAttribute("aria-pressed", String(entry === selected));
      button.lang = "sa-Latn";
      button.textContent = entry.headword;
      results.append(button);
    }
    const first = matches.length ? offset + 1 : 0;
    pager.querySelector("span").textContent = first + "–" +
      Math.min(offset + pageSize, matches.length) + " of " + matches.length.toLocaleString();
    pager.querySelector("[data-prev]").disabled = offset === 0;
    pager.querySelector("[data-next]").disabled = offset + pageSize >= matches.length;
    drawEntry();
  }

  function buildDialog() {
    const element = document.createElement("dialog");
    element.className = "verpoorten-dialog";
    element.setAttribute("aria-labelledby", "verpoorten-dialog-title");
    element.innerHTML = [
      '<header class="dictionary-dialog-header"><div><h2 id="verpoorten-dialog-title">Verpoorten dictionary</h2>',
      '<p>Sanskrit, French and English · University of Strasbourg, 2025</p></div>',
      '<form method="dialog"><button class="icon-button" type="submit" aria-label="Close dictionary">×</button></form></header>',
      '<div class="dictionary-toolbar"><form data-dictionary-search>',
      '<label>Search dictionary<input type="search" name="query" placeholder="Headword, gloss or citation"></label>',
      '<label>Search in<select name="scope"><option value="all">Headwords and entry text</option>',
      '<option value="headword">Headwords</option></select></label><button type="submit">Search</button></form>',
      '<div class="dictionary-download"><label>Import publisher PDF<input data-dictionary-file type="file" accept=".pdf,application/pdf"></label>',
      '<a href="' + VERPOORTEN_PDF_URL + '" target="_blank" rel="noopener">Official PDF</a></div></div>',
      '<p class="dictionary-status" role="status"></p>',
      '<div class="dictionary-layout"><div class="dictionary-results" aria-label="Dictionary entries"></div>',
      '<article class="dictionary-article" aria-label="Selected entry" tabindex="0"></article></div>',
      '<div class="dictionary-pager"><button type="button" data-prev>Previous</button><span></span>',
      '<button type="button" data-next>Next</button></div>',
    ].join("");
    document.body.append(element);
    const form = element.querySelector("[data-dictionary-search]");
    query = form.elements.query;
    scope = form.elements.scope;
    results = element.querySelector(".dictionary-results");
    article = element.querySelector(".dictionary-article");
    status = element.querySelector(".dictionary-status");
    pager = element.querySelector(".dictionary-pager");
    fileInput = element.querySelector("[data-dictionary-file]");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      search();
      results.scrollTop = 0;
    });
    results.addEventListener("click", (event) => {
      const button = event.target.closest("[data-entry-index]");
      if (!button) return;
      selected = entries[Number(button.dataset.entryIndex)];
      results.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      drawEntry();
    });
    pager.addEventListener("click", (event) => {
      if (event.target.matches("[data-prev]")) offset = Math.max(0, offset-pageSize);
      else if (event.target.matches("[data-next]") && offset+pageSize < matches.length) offset += pageSize;
      else return;
      selected = matches[offset];
      drawResults();
      results.scrollTop = 0;
    });
    fileInput.addEventListener("change", () => {
      const file = fileInput.files[0];
      fileInput.value = "";
      if (file) void loadPdf(() => file.arrayBuffer());
    });
    return element;
  }

  async function open(term, id) {
    await restoration;
    dialog ||= buildDialog();
    if (!dialog.open) dialog.showModal();
    query.value = term;
    scope.value = "all";
    if (!busy) updateStatus(entries.length ? entries.length.toLocaleString() + " dictionary entries" : "");
    search(id);
    useConfiguredSource();
    query.focus();
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-verpoorten-open],[data-verpoorten-entry]");
    if (!button) return;
    const id = button.dataset.verpoortenEntry == null ? undefined : Number(button.dataset.verpoortenEntry);
    const term = id == null ? button.dataset.verpoortenOpen : entries[id]?.headword || "";
    void open(term, id);
  });

  window.VIMSIKA_VERPOORTEN = { exact, entryLink, opener, find, isLoaded: () => entries.length > 0 };
})();
