(() => {
  const storagePrefix = "vimsika-personal-note-v1:";
  const batchSize = 24;
  const unsaved = new Map();
  let passageId = "v1";
  let kind = "alignment";
  let limit = batchSize;
  let lastRender;
  let returnFocus;
  let controls;

  function readPersonalNote(id) {
    if (unsaved.has(id)) return unsaved.get(id);
    try {
      return localStorage.getItem(storagePrefix + id) || "";
    } catch {
      return "";
    }
  }

  function sourceNotes(passage) {
    return state.corpus.sources.flatMap((source) => {
      const witness = passage.texts[source.id];
      const body = [...new Set([witness?.note, witness?.coverageNote, witness?.mappingNote].filter(Boolean))].join("\n\n");
      if (!body.trim()) return [];
      const locator = [...new Set((witness.sourceLocators || []).map((item) => item.locator).filter(Boolean))].join(", ");
      return [{
        passage,
        heading: source.label,
        context: [passage.label, locator].filter(Boolean).join(" · "),
        sourceId: witnessUnavailable(witness) ? "" : source.id,
        body,
      }];
    });
  }

  function alignmentNotes(passage) {
    const localAlignments = new Set(state.editorData.alignments.map((item) => item.id));
    return phraseAlignments(passage).flatMap((unit) => {
      const entries = [];
      const label = unit.number || unit.label || passage.label;
      const loc = unit.level === "sentence" ? unit.id : "";
      const sectionEdit = localSectionEditFor(passage.id, unit.id);
      const local = localAlignments.has(unit.id) || Boolean(sectionEdit?.note === unit.note && sectionEdit?.note);
      if (unit.note?.trim() && (!unit.alignmentPolicy || unit.sentenceEdited)) {
        entries.push({
          passage,
          heading: unit.label || label,
          context: [passage.label, label, local ? "Browser draft" : alignmentStatusLabel(unit)].join(" · "),
          unitId: loc,
          body: unit.note,
        });
      }
      for (const [sourceId, ids] of Object.entries(unit.targetTokenIds || {})) {
        const evidence = sourceReadingEvidence(passage, sourceId, unit, ids);
        if (!evidence) continue;
        entries.push({
          passage,
          heading: sourceById(sourceId)?.label || sourceId,
          context: [passage.label, label, alignmentSuggestionLabel(unit, sourceId) ||
            (evidence.reviewStatus === "partial-source-reading" ? "Partial source reading · draft" : "Source reading · draft")].join(" · "),
          sourceId,
          unitId: loc,
          body: evidence.note,
        });
      }
      return entries;
    });
  }

  function personalNotes(passage) {
    const body = readPersonalNote(passage.id);
    return body.trim() ? [{passage, heading: passage.label, context: "Personal · this browser", body}] : [];
  }

  function noteCard(entry) {
    const personal = kind === "personal";
    const target = entry.unitId ? "Focus in Reading" : entry.sourceId ? "Show witness in Reading" : "Go to passage";
    return `<details class="reader-note">
      <summary><strong>${escapeHtml(entry.heading)}</strong><small>${escapeHtml(entry.context)}</small></summary>
      <div class="reader-note-body">
        <p>${escapeHtml(entry.body)}</p>
        <button type="button" class="text-button" data-note-jump="${escapeAttribute(entry.passage.id)}"
          data-note-unit="${escapeAttribute(entry.unitId || "")}" data-note-source="${escapeAttribute(entry.sourceId || "")}">${personal ? "Edit note" : target}</button>
      </div>
    </details>`;
  }

  function renderPersonalNote(passage) {
    controls.context.textContent = passage.label;
    controls.content.innerHTML = `
      <label class="visually-hidden" for="personalPassageNote">Personal note for ${escapeHtml(passage.label)}</label>
      <textarea id="personalPassageNote" placeholder="Write a note for this passage…" rows="5"></textarea>
      <p id="personalNoteStatus" class="reader-notes-context" role="status"></p>`;
    const field = controls.content.querySelector("textarea");
    const status = controls.content.querySelector("#personalNoteStatus");
    field.value = readPersonalNote(passage.id);
    const saved = "Notes are saved in this browser.";
    const unavailable = "Browser storage is unavailable. Keep this tab open to retain this note.";
    status.textContent = unsaved.has(passage.id) ? unavailable : saved;
    field.setAttribute("aria-describedby", "personalNoteStatus");
    field.addEventListener("input", () => {
      try {
        const key = storagePrefix + passage.id;
        if (field.value) localStorage.setItem(key, field.value);
        else localStorage.removeItem(key);
        unsaved.delete(passage.id);
        status.textContent = saved;
      } catch {
        unsaved.set(passage.id, field.value);
        status.textContent = unavailable;
      }
    });
  }

  function normalize(text) {
    return text.normalize("NFC").toLowerCase();
  }

  function refresh() {
    if (!controls || controls.panel.hidden) return;
    const passage = passageById(passageId);
    if (!passage) return;
    const all = controls.scope.value === "all";
    const editing = kind === "personal" && !all;
    controls.search.hidden = editing;
    const query = editing ? "" : normalize(controls.search.value.trim());
    const revision = kind === "alignment" ? renderCacheKey() : "";
    const key = JSON.stringify([all ? "all" : passage.id, kind, query, limit, revision]);
    if (key === lastRender) return;
    lastRender = key;
    if (editing) {
      renderPersonalNote(passage);
      return;
    }

    const collect = kind === "alignment" ? alignmentNotes : kind === "source" ? sourceNotes : personalNotes;
    const entries = (all ? state.corpus.passages : [passage])
      .flatMap(collect)
      .filter((entry) => !query || normalize(`${entry.heading} ${entry.context} ${entry.body}`).includes(query));
    const where = all ? "All passages" : passage.label;
    controls.context.textContent = `${where} · ${entries.length} ${entries.length === 1 ? "note" : "notes"}`;
    const more = entries.length > limit;
    controls.content.innerHTML = entries.length
      ? entries.slice(0, limit).map(noteCard).join("") +
        (more ? '<button class="account-button notes-more" data-notes-more type="button">Show more notes</button>' : "")
      : '<p class="reader-notes-empty">No matching notes.</p>';
  }

  function isOpenFor(id) {
    return Boolean(controls && !controls.panel.hidden && passageId === id);
  }

  function updateTriggers() {
    controls.toggle.setAttribute("aria-expanded", String(!controls.panel.hidden));
    document.querySelectorAll("[data-passage-notes]").forEach((button) => {
      button.setAttribute("aria-expanded", String(isOpenFor(button.dataset.passageNotes)));
    });
  }

  function setPassage(id) {
    if (!passageById(id) || passageId === id) return;
    passageId = id;
    if (controls?.scope.value !== "all") limit = batchSize;
    if (controls) updateTriggers();
    refresh();
  }

  function open(trigger) {
    returnFocus = trigger;
    const id = trigger.dataset.passageNotes;
    if (id) {
      controls.scope.value = "passage";
      controls.search.value = "";
      limit = batchSize;
      setPassage(id);
    }
    controls.panel.hidden = false;
    document.body.classList.add("notes-panel-open");
    updateTriggers();
    refresh();
    controls.panel.scrollTop = 0;
    controls.close.focus({preventScroll: true});
  }

  function close() {
    controls.panel.hidden = true;
    document.body.classList.remove("notes-panel-open");
    updateTriggers();
    const replacement = [...document.querySelectorAll("[data-passage-notes]")]
      .find((button) => button.dataset.passageNotes === returnFocus?.dataset.passageNotes);
    const trigger = returnFocus?.isConnected ? returnFocus : replacement || controls.toggle;
    trigger.focus({preventScroll: true});
  }

  function bind() {
    controls = {
      panel: document.getElementById("notesPanel"),
      toggle: document.getElementById("notesToggle"),
      close: document.getElementById("notesClose"),
      scope: document.getElementById("notesScope"),
      search: document.getElementById("notesSearch"),
      context: document.getElementById("notesContext"),
      content: document.getElementById("notesContent"),
    };
    controls.toggle.addEventListener("click", () => {
      if (controls.panel.hidden) open(controls.toggle);
      else close();
    });
    controls.close.addEventListener("click", close);
    controls.panel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    });
    document.getElementById("reader").addEventListener("click", (event) => {
      const button = event.target.closest("[data-passage-notes]");
      if (button) open(button);
    });
    document.getElementById("notesKinds").addEventListener("click", (event) => {
      const button = event.target.closest("[data-note-kind]");
      if (!button || button.dataset.noteKind === kind) return;
      kind = button.dataset.noteKind;
      button.parentElement.querySelectorAll("[data-note-kind]").forEach((choice) => {
        choice.setAttribute("aria-pressed", String(choice === button));
      });
      limit = batchSize;
      refresh();
    });
    controls.search.addEventListener("input", () => {
      limit = batchSize;
      refresh();
    });
    controls.scope.addEventListener("change", () => {
      limit = batchSize;
      refresh();
    });
    controls.content.addEventListener("click", (event) => {
      if (event.target.closest("[data-notes-more]")) {
        const firstNewIndex = limit;
        limit += batchSize;
        refresh();
        controls.content.querySelectorAll(".reader-note summary")[firstNewIndex]?.focus();
        return;
      }
      const button = event.target.closest("[data-note-jump]");
      if (!button) return;
      setPassage(button.dataset.noteJump);
      if (kind === "personal") {
        controls.scope.value = "passage";
        refresh();
      }
      showNotesPassage(button.dataset.noteJump, button.dataset.noteUnit, button.dataset.noteSource);
      if (kind === "personal") document.getElementById("personalPassageNote")?.focus({preventScroll: true});
    });
    window.addEventListener("storage", (event) => {
      if (kind !== "personal" || controls.panel.hidden || event.storageArea !== localStorage ||
          (event.key !== null && !event.key.startsWith(storagePrefix))) return;
      if (document.activeElement?.id === "personalPassageNote") return;
      lastRender = undefined;
      refresh();
    });
  }

  window.ReaderNotes = {bind, isOpenFor, refresh, setPassage};
})();
