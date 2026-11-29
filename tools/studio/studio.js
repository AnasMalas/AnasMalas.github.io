(function () {
  const config = window.__STUDIO__ || {};
  const library = document.querySelector('[data-library]');
  const canvas = document.querySelector('[data-canvas]');
  const search = document.querySelector('[data-search]');
  const editButton = document.querySelector('[data-edit]');
  const saveButton = document.querySelector('[data-save]');
  const syncButton = document.querySelector('[data-sync]');
  const revertButton = document.querySelector('[data-revert]');
  const publishOpenButton = document.querySelector('[data-open-publish]');
  const formatbar = document.querySelector('[data-formatbar]');
  const stateElement = document.querySelector('[data-state]');
  const titleElement = document.querySelector('[data-title]');
  const kindElement = document.querySelector('[data-kind]');
  const branchElement = document.querySelector('[data-branch]');
  const picker = document.querySelector('[data-picker]');
  const detailsDialog = document.querySelector('[data-details-dialog]');
  const cropDialog = document.querySelector('[data-crop-dialog]');
  const publishDialog = document.querySelector('[data-publish-dialog]');
  const changesLog = document.querySelector('[data-changes-log]');
  const publishNow = document.querySelector('[data-publish-now]');
  const publishNote = document.querySelector('[data-publish-note]');
  const undoRow = document.querySelector('[data-undo-row]');
  const lastPublish = document.querySelector('[data-last-publish]');
  const toast = document.querySelector('[data-toast]');
  const detailFields = Object.fromEntries(Array.from(document.querySelectorAll('[data-detail]')).map((field) => [field.dataset.detail, field]));
  const inlineFile = document.querySelector('[data-inline-file]');
  const leadFile = document.querySelector('[data-lead-file]');
  const compositionTools = document.querySelector('[data-composition]');
  const surfaceMatrix = document.querySelector('[data-surface-matrix]');
  const defaultOpenButtons = Array.from(document.querySelectorAll('[data-default-open]'));
  const desktopRatioButtons = Array.from(document.querySelectorAll('[data-desktop-ratio]'));

  const desktopRatios = {
    '16:10': { width: 1440, height: 900, size: '1440 × 900' },
    '16:9': { width: 1440, height: 810, size: '1440 × 810' }
  };
  let desktopRatio = '16:10';
  try { desktopRatio = localStorage.getItem('studio-desktop-ratio') || desktopRatio; } catch {}
  if (!desktopRatios[desktopRatio]) desktopRatio = '16:10';
  const initialDesktop = desktopRatios[desktopRatio];

  const viewDefinitions = {
    'desktop-light': { label: 'Desktop · light', ...initialDesktop, theme: 'light', phone: false },
    'mobile-light': { label: 'Mobile · light', size: '390 × 844', width: 390, height: 844, theme: 'light', phone: true },
    'desktop-dark': { label: 'Desktop · dark', ...initialDesktop, theme: 'dark', phone: false },
    'mobile-dark': { label: 'Mobile · dark', size: '390 × 844', width: 390, height: 844, theme: 'dark', phone: true }
  };
  const frameObserver = new ResizeObserver((entries) => entries.forEach(({ target }) => fitFrame(target.querySelector('iframe'))));
  const canvasObserver = new ResizeObserver(() => layoutCanvas(visibleViews()));

  let site = null;
  let items = [];
  let selected = null;
  let editing = false;
  let dirty = false;
  let legacyDirty = false;
  let activeFrame = null;
  let activeRange = null;
  let toastTimer = null;
  let previewMode = 'dedicated';
  let variantSettings = {};
  let defaultExpanded = false;
  let draftContent = null;
  let cropDialogSurface = null;
  let lastEditTarget = null;
  let lastContext = null;
  let legacyBase = null;
  let focusMode = false;
  const contextBar = document.querySelector('[data-context]');
  const counter = document.querySelector('[data-counter]');
  const focusButton = document.querySelector('[data-focus]');
  const topActions = document.querySelector('.top-actions');
  const viewbar = document.querySelector('.viewbar');

  // The on-page editor (wysiwyg.js): writes edits straight into templates and data files.
  const wysiwyg = window.createStudioWysiwyg({
    api: (path, options) => api(path, options),
    toast: (message) => showToast(message),
    setState: (message, tone) => setState(message, tone),
    frames: () => Array.from(canvas.querySelectorAll('[data-frame]')),
    markDirty: () => setDirty(true, true),
    // Undo went back to the saved version of the page.
    markClean: () => { if (!legacyDirty) { clearDraft(); setDirty(false); } },
    history: (state) => showHistory(state),
    // Undoing a quality change makes that quality's files again.
    photoLevel: async (src, level) => {
      setState(`Making the ${(QUALITY_NAMES[level] || level).toLowerCase()} version…`, 'busy');
      const done = await api('/api/photo/quality', { method: 'POST', body: JSON.stringify({ src, level }) });
      photoPopSrc = null;
      return done.images;
    },
    isDirty: () => dirty,
    save: () => save(),
    fileData: (file) => fileData(file),
    reloadPreviews: () => { setDirty(false); rememberFrameViews(); renderFrames(); },
    renderContext: (info) => renderContext(info),
    photoWidth: (value) => showPhotoWidth(value),
    spaceSize: (value) => showSpaceSize(value),
    reposition: () => placePhotoPop()
  });

  // ---- The photo popup: next to the selected photo, its quality (Low, Medium, High,
  // Lossless) with each one's file size, and Full width.
  const photoPop = document.querySelector('[data-photo-pop]');
  const QUALITY_NAMES = { low: 'Low', medium: 'Medium', high: 'High', lossless: 'Lossless' };
  let photoPopSrc = null;
  let photoPopInfo = null;
  const fileSize = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

  function placePhotoPop() {
    const box = photoPop.hidden ? null : wysiwyg.photoBox();
    if (!box) { if (!photoPop.hidden && !wysiwyg.photoBox()) photoPop.hidden = true; return; }
    const width = photoPop.offsetWidth;
    const height = photoPop.offsetHeight;
    // Beside the photo, right or left, even over the next preview, so the photo itself stays
    // clear to drag; over its top right corner only when the window has no room either side.
    let left = box.right + 10;
    if (left + width > window.innerWidth - 6) left = box.left - width - 10;
    if (left < 6) left = Math.max(6, box.right - width - 8);
    const top = Math.min(Math.max(box.top, box.frame.top + 6), Math.max(box.frame.top + 6, Math.min(box.bottom, box.frame.bottom) - height));
    photoPop.style.left = `${Math.round(left)}px`;
    photoPop.style.top = `${Math.round(top)}px`;
  }

  // A photo's caption, and in a row of photos, one caption under the whole row.
  function captionButtons(image, button) {
    return `${button('caption', image.caption ? 'Remove caption' : 'Caption', image.caption ? 'Take the caption off this photo' : 'Write a caption under this photo')}${image.row ? button('rowCaption', image.rowCaption ? 'Remove row caption' : 'Row caption', image.rowCaption ? 'Take the caption off the row' : 'One caption under the whole row of photos') : ''}`;
  }

  function renderPhotoPop(result, busy = '') {
    const info = photoPopInfo;
    const popButton = (act, label, title) => `<button type="button" data-pop-act="${act}" title="${escapeHtml(title)}">${label}</button>`;
    const full = `${info?.sizable && info.width < 100 ? '<button type="button" data-pop-full title="Make the photo the column\'s full width">Full width</button>' : ''}${info ? `<div class="pop-actions">${captionButtons(info, popButton)}</div>` : ''}`;
    const hint = '<p>Drag a photo onto another photo\'s side to put them side by side.</p>';
    if (!result) { photoPop.innerHTML = `<strong>Quality</strong><div class="pop-note">Measuring sizes…</div>${full}${hint}`; return; }
    if (!result.original) {
      photoPop.innerHTML = `<strong>Quality</strong><div class="pop-note">Studio doesn't have this photo's original, so its quality is fixed. Use Replace… with the original to choose one.</div>${full}${hint}`;
      return;
    }
    const widths = result.widths || {};
    // A video's top level is near-lossless, not lossless (that would be many times larger).
    const levelName = (level) => (result.video && level === 'lossless' ? 'Best' : QUALITY_NAMES[level]);
    const kindNote = (level) => (!result.video && result.kinds[level] !== 'webp' ? ` · ${result.kinds[level].toUpperCase()}` : '');
    const buttons = Object.keys(QUALITY_NAMES).map((level) => `<button type="button" data-pop-level="${level}"${result.level === level ? ' aria-pressed="true"' : ''}${busy ? ' disabled' : ''}><span>${levelName(level)}</span><small>${widths[level] ? `${widths[level]} px · ` : ''}${fileSize(result.sizes[level])}${kindNote(level)}</small></button>`).join('');
    // Low is one file at the page's size; the others add a wider one for sharp screens.
    // A video is one file for every screen.
    const sharpNote = result.video
      ? '<div class="pop-note">Video (MP4): every screen loads the size shown. High and Best go up to twice the page\'s width, sharper on 4K, Mac and phone screens.</div>'
      : widths.low && widths.medium > widths.low
        ? `<div class="pop-note">Sizes are the file a sharp screen loads (4K, Mac, phone). Low is ${widths.low} px only, so it looks soft on those.</div>`
        : '';
    photoPop.innerHTML = `<strong>Quality</strong><div class="pop-levels">${buttons}</div>${busy ? `<div class="pop-note">${busy}</div>` : sharpNote}${full}${hint}`;
    photoPop.dataset.result = JSON.stringify(result);
  }

  async function showPhotoPop(info) {
    if (!info?.image || !editing) { photoPop.hidden = true; photoPopSrc = null; return; }
    photoPopInfo = info.image;
    photoPop.hidden = false;
    if (photoPopSrc !== info.image.src) {
      photoPopSrc = info.image.src;
      renderPhotoPop(null);
      placePhotoPop();
      try {
        const result = await api('/api/photo/variants', { method: 'POST', body: JSON.stringify({ src: info.image.src }) });
        if (photoPopSrc === info.image.src) renderPhotoPop(result);
      } catch (error) {
        if (photoPopSrc === info.image.src) photoPop.innerHTML = `<strong>Quality</strong><div class="pop-note">${escapeHtml(error.message)}</div>`;
      }
    } else if (photoPop.dataset.result) renderPhotoPop(JSON.parse(photoPop.dataset.result));
    placePhotoPop();
  }

  photoPop.addEventListener('mousedown', (event) => { if (event.target.closest('button')) event.preventDefault(); });
  photoPop.addEventListener('click', async (event) => {
    if (event.target.closest('[data-pop-full]')) { wysiwyg.act('fullWidth'); return; }
    const popAct = event.target.closest('[data-pop-act]')?.dataset.popAct;
    if (popAct) { wysiwyg.act(popAct); return; }
    const level = event.target.closest('[data-pop-level]')?.dataset.popLevel;
    if (!level || !photoPop.dataset.result) return;
    const result = JSON.parse(photoPop.dataset.result);
    renderPhotoPop(result, `Making the ${(result.video && level === 'lossless' ? 'best' : QUALITY_NAMES[level].toLowerCase())} version…`);
    try {
      const done = await api('/api/photo/quality', { method: 'POST', body: JSON.stringify({ src: photoPopSrc, level }) });
      wysiwyg.applyPhotoFiles(done.images, { src: photoPopSrc, from: result.level, to: level });
      result.level = level;
      photoPopSrc = done.images[0].src;
      renderPhotoPop(result);
      // A photo's largest file; a video's MP4.
      const main = result.video ? done.images[0] : done.images[done.images.length - 1];
      showToast(`${result.video && level === 'lossless' ? 'Best' : QUALITY_NAMES[level]} quality: ${main.width} px, ${fileSize(main.size)}. Save to keep it on the page.`);
    } catch (error) {
      renderPhotoPop(result);
      showToast(error.message);
    }
  });

  // Keeps the bar's space controls in step while the space's handle is dragged.
  function showSpaceSize(value) {
    contextBar.querySelectorAll('[data-context-input="space"]').forEach((field) => {
      if (document.activeElement !== field) field.value = String(value);
    });
  }

  // Undo and Redo in the toolbar, greyed out when there's nothing to go back or forward to.
  function showHistory({ undo, redo }) {
    setEnabled(document.querySelector('[data-undo]'), undo > 0, 'Nothing to undo');
    setEnabled(document.querySelector('[data-redo]'), redo > 0, 'Nothing to redo');
    const undoButton = document.querySelector('[data-undo]');
    if (undoButton) undoButton.title = undo > 0 ? `Undo (Ctrl+Z) · ${undo} step${undo === 1 ? '' : 's'} back` : 'Undo (Ctrl+Z) · Nothing to undo';
  }

  // Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) undo and redo page changes from anywhere in Studio,
  // except in a text box or the code panel, which keep their own.
  function undoShortcut(event) {
    if (!editing || !(event.ctrlKey || event.metaKey) || event.altKey) return false;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return false;
    if (event.target.closest?.('textarea, select, [contenteditable="true"], [data-code-panel], dialog, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"])')) return false;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) wysiwyg.redo(); else wysiwyg.undo();
    return true;
  }

  // Keeps the bar's width slider in step while the photo's corner is dragged.
  function showPhotoWidth(value) {
    const slider = contextBar.querySelector('[data-context-input="photoWidth"]');
    if (slider && document.activeElement !== slider) slider.value = String(value);
    const output = contextBar.querySelector('[data-photo-width]');
    if (output) output.textContent = `${value}%`;
    contextBar.querySelectorAll('[data-act^="align-"]').forEach((alignButton) => {
      alignButton.disabled = value >= 100;
      alignButton.title = value >= 100 ? 'Narrow the photo first' : `Align the photo ${alignButton.dataset.act.slice(6)}`;
      if (value >= 100) alignButton.removeAttribute('aria-pressed');
      else if (!contextBar.querySelector('[data-act^="align-"][aria-pressed]') && alignButton.dataset.act === 'align-center') alignButton.setAttribute('aria-pressed', 'true');
    });
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.method && options.method !== 'GET' ? { 'X-Studio-Token': config.token } : {}),
        ...(options.headers || {})
      }
    });
    const result = await response.json().catch(() => ({ ok: false, error: 'The Studio returned an unreadable response.' }));
    if (!response.ok || !result.ok) throw new Error(result.error || 'Studio action failed.');
    return result;
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  function setState(message, tone = '') {
    stateElement.dataset.tone = tone;
    stateElement.title = message;
    stateElement.querySelector('span').textContent = message;
  }

  // `dirty`: anything unsaved. `legacyDirty`: unsaved post or About fields, which save to
  // studioContent.json; on-page edits elsewhere are tracked by the on-page editor.
  function setDirty(next = true, onPage = false) {
    dirty = next;
    if (!next) legacyDirty = false;
    else if (!onPage) legacyDirty = true;
    saveButton.disabled = !dirty;
    updateRevert();
    if (dirty) setState('Unsaved changes · draft kept', 'busy');
    else if (editing) setState('Editing', 'good');
    else setState('Saved locally', 'good');
    if (dirty && editing) scheduleDraft();
  }

  // ---- Autosave: unsaved writing is kept in this browser per page, and comes back when
  // you edit the page again. A draft only goes back into parts that still look as they did.
  let draftTimer = null;
  const draftKey = (item = selected) => (item ? `studio-draft:${item.id}` : '');

  function readDraft(item = selected) {
    try { return JSON.parse(localStorage.getItem(draftKey(item)) || 'null'); } catch { return null; }
  }

  function clearDraft(item = selected) {
    clearTimeout(draftTimer);
    try { if (item) localStorage.removeItem(draftKey(item)); } catch {}
  }

  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(writeDraft, 700);
  }

  function writeDraft() {
    clearTimeout(draftTimer);
    if (!selected || !editing || !dirty) return false;
    const page = wysiwyg.draft();
    let legacy = null;
    if (legacyDirty && legacyBase) {
      const frame = canvas.querySelector('[data-frame]');
      const fields = frame?.contentDocument ? fieldsFor(frame.contentDocument) : {};
      if (fields.body) legacy = { base: legacyBase, title: fields.title?.textContent || '', bodyHtml: fields.body.innerHTML };
    }
    if (!page && !legacy) return false;
    try {
      localStorage.setItem(draftKey(), JSON.stringify({ saved: Date.now(), page, legacy }));
      return true;
    } catch { return false; }
  }

  function groupLabel(value) {
    return ({
      home: 'Site',
      articles: 'Articles',
      projects: 'Projects',
      'open-source': 'Open source',
      bcv2: 'BCv2',
      pages: 'Pages'
    })[value] || value;
  }

  function renderLibrary(filter = '') {
    const query = filter.trim().toLowerCase();
    const visible = items.filter((item) => !query || item.title.toLowerCase().includes(query) || groupLabel(item.group).toLowerCase().includes(query));
    const groups = [];
    visible.forEach((item) => { if (!groups.includes(item.group)) groups.push(item.group); });
    library.innerHTML = groups.map((group) => {
      const orderedPosts = items.filter((item) => item.type === 'post' && item.group === group);
      const buttons = visible.filter((item) => item.group === group).map((item) => {
        const orderIndex = orderedPosts.findIndex((post) => post.id === item.id);
        const ordering = item.type === 'post' ? `<span class="library-order" aria-label="Move ${escapeHtml(item.title)}"><button type="button" data-move-item="${item.id}" data-move="up" title="Move earlier" aria-label="Move earlier"${orderIndex <= 0 ? ' disabled' : ''}>↑</button><button type="button" data-move-item="${item.id}" data-move="down" title="Move later" aria-label="Move later"${orderIndex < 0 || orderIndex >= orderedPosts.length - 1 ? ' disabled' : ''}>↓</button></span>` : '';
        return `<div class="library-row${selected?.id === item.id ? ' active' : ''}"><button class="library-item${selected?.id === item.id ? ' active' : ''}" type="button" data-item="${item.id}">${escapeHtml(item.title)}</button>${ordering}</div>`;
      }).join('');
      return `<div class="library-group">${escapeHtml(groupLabel(group))}</div>${buttons}`;
    }).join('');
    library.querySelectorAll('[data-item]').forEach((button) => button.addEventListener('click', () => selectItem(items.find((item) => item.id === button.dataset.item))));
    library.querySelectorAll('[data-move-item]').forEach((button) => button.addEventListener('click', () => moveItem(button.dataset.moveItem, button.dataset.move)));
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>\"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
  }

  function visibleViews() {
    return Array.from(document.querySelectorAll('.view-options input:checked')).map((input) => input.value);
  }

  function layoutCanvas(views) {
    canvas.style.gridTemplateColumns = '';
    canvas.style.gridTemplateRows = '';
    if (views.length >= 3 && splits.rows) canvas.style.gridTemplateRows = `minmax(0, ${splits.rows}fr) minmax(0, ${1 - splits.rows}fr)`;
    if (views.length >= 2 && splits.columns) {
      // Set by dragging the line between the previews.
      canvas.style.gridTemplateColumns = `minmax(0, ${splits.columns}fr) minmax(0, ${1 - splits.columns}fr)`;
    } else if (views.length === 2) {
      const desktopIndex = views.findIndex((key) => !viewDefinitions[key].phone);
      const mobileIndex = views.findIndex((key) => viewDefinitions[key].phone);
      if (desktopIndex >= 0 && mobileIndex >= 0) {
        const innerWidth = Math.max(1, canvas.clientWidth - 30);
        const previewBodyHeight = Math.max(1, canvas.clientHeight - 66);
        const desktopView = viewDefinitions[views[desktopIndex]];
        const desktopIdeal = Math.ceil(previewBodyHeight * (desktopView.width / desktopView.height) + 16);
        const desktopWidth = clamp(desktopIdeal, Math.round(innerWidth * .52), innerWidth - 150);
        const mobileWidth = innerWidth - desktopWidth;
        canvas.style.gridTemplateColumns = views.map((_, index) => `${index === desktopIndex ? desktopWidth : mobileWidth}px`).join(' ');
      }
    }
    placeSplitHandles(views);
  }

  // ---- Resizing: drag the line between the previews, or the edge of the page list or the
  // code panel. Double-click a line to put it back. Kept in this browser.
  const splits = { library: null, code: null, columns: null, rows: null };
  try { Object.assign(splits, JSON.parse(localStorage.getItem('studio-splits') || '{}')); } catch {}

  function applyShellSplits() {
    const shellElement = document.querySelector('.studio-shell');
    if (splits.library) shellElement.style.setProperty('--library-w', `${splits.library}px`); else shellElement.style.removeProperty('--library-w');
    if (splits.code) shellElement.style.setProperty('--code-w', `${splits.code}px`); else shellElement.style.removeProperty('--code-w');
  }

  function placeSplitHandles(views) {
    const columns = canvas.querySelector('[data-split="columns"]');
    const rows = canvas.querySelector('[data-split="rows"]');
    if (!columns || !rows) return;
    columns.hidden = views.length < 2;
    rows.hidden = views.length < 3;
    requestAnimationFrame(() => {
      const first = canvas.querySelector('.preview')?.getBoundingClientRect();
      const box = canvas.getBoundingClientRect();
      if (!first) return;
      columns.style.left = `${first.right - box.left}px`;
      rows.style.top = `${first.bottom - box.top}px`;
    });
  }

  document.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest?.('[data-split]');
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    const kind = handle.dataset.split;
    const shellElement = document.querySelector('.studio-shell');
    document.body.classList.add('resizing', kind === 'rows' ? 'resizing-rows' : 'resizing-columns');
    handle.classList.add('dragging');
    const move = (moveEvent) => {
      const shellBox = shellElement.getBoundingClientRect();
      const canvasBox = canvas.getBoundingClientRect();
      if (kind === 'library') splits.library = Math.round(clamp(moveEvent.clientX - shellBox.left, 150, 460));
      else if (kind === 'code') splits.code = Math.round(clamp(shellBox.right - moveEvent.clientX, 300, shellBox.width * .7));
      else if (kind === 'columns') splits.columns = clamp((moveEvent.clientX - canvasBox.left) / canvasBox.width, .15, .85);
      else splits.rows = clamp((moveEvent.clientY - canvasBox.top) / canvasBox.height, .15, .85);
      applyShellSplits();
      if (kind === 'columns' || kind === 'rows') layoutCanvas(visibleViews());
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      document.body.classList.remove('resizing', 'resizing-rows', 'resizing-columns');
      handle.classList.remove('dragging');
      try { localStorage.setItem('studio-splits', JSON.stringify(splits)); } catch {}
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end, { once: true });
  });
  document.addEventListener('dblclick', (event) => {
    const handle = event.target.closest?.('[data-split]');
    if (!handle) return;
    splits[handle.dataset.split] = null;
    applyShellSplits();
    layoutCanvas(visibleViews());
    try { localStorage.setItem('studio-splits', JSON.stringify(splits)); } catch {}
  });

  function setDesktopRatio(nextRatio, rerender = true) {
    const dimensions = desktopRatios[nextRatio];
    if (!dimensions) return;
    desktopRatio = nextRatio;
    ['desktop-light', 'desktop-dark'].forEach((key) => Object.assign(viewDefinitions[key], dimensions));
    desktopRatioButtons.forEach((button) => button.classList.toggle('active', button.dataset.desktopRatio === desktopRatio));
    try { localStorage.setItem('studio-desktop-ratio', desktopRatio); } catch {}
    if (rerender && selected) renderFrames();
  }

  function previewUrl(frameKey) {
    const shared = selected?.type === 'post' && previewMode === 'shared';
    const url = new URL(shared ? selected.sectionUrl : (selected?.url || '/'), window.location.origin);
    url.searchParams.set('studio-preview', `${Date.now()}-${frameKey}`);
    // Editing: the server keeps the page's scripts off, so the page is exactly what its template made.
    if (editing) url.searchParams.set('studio-edit', '1');
    if (shared) url.hash = selected.id;
    return `${url.pathname}${url.search}${url.hash}`;
  }

  function selectItem(item, options = {}) {
    if (!item) return;
    if (dirty) {
      // Unsaved writing stays as a draft for that page; anything else unsaved needs a yes.
      const kept = writeDraft();
      if (!kept && !window.confirm('Discard the unsaved changes on this page?')) return;
      if (kept) showToast(`Draft kept for ${selected.title}. It comes back when you edit that page.`);
    }
    selected = item;
    legacyBase = null;
    editing = false;
    dirty = false;
    legacyDirty = false;
    wysiwyg.reset();
    activeFrame = null;
    activeRange = null;
    draftContent = null;
    previewMode = options.previewMode || 'dedicated';
    variantSettings = JSON.parse(JSON.stringify(item.presentation?.variants || {}));
    defaultExpanded = Boolean(item.presentation?.defaultExpanded);
    titleElement.textContent = item.title;
    picker.value = item.id;
    kindElement.textContent = item.kind || 'Page';
    editButton.textContent = 'Edit';
    editButton.disabled = false;
    if (item.source && !codePanel.hidden && !code.dirty) openSource(item.source).catch((error) => showToast(error.message));
    saveButton.disabled = true;
    formatbar.hidden = true;
    compositionTools.hidden = item.type !== 'post';
    populateDetails();
    renderLibrary(search.value);
    renderFrames();
    setState(readDraft() ? 'Draft kept · click Edit to continue it' : 'Saved locally', readDraft() ? 'busy' : 'good');
    updateToolbar();
    updateRevert();
  }

  function populateDetails() {
    const metadata = selected?.presentation || {};
    Object.entries(detailFields).forEach(([key, field]) => { field.value = metadata[key] || ''; });
    updateVariantControls();
  }

  function variantFor(mode, device, create = false) {
    const metadata = selected?.presentation || {};
    const defaults = {
      titlePlacement: metadata.titlePlacement || 'bottom',
      cropAspect: device === 'mobile' ? 'landscape' : 'wide',
      cropX: 0,
      cropY: 0,
      cropZoom: 1,
      cropFill: 'blank',
      cropColor: '#252525'
    };
    const saved = variantSettings?.[mode]?.[device] || {};
    if (!create) return { ...defaults, ...saved };
    variantSettings[mode] ||= {};
    variantSettings[mode][device] = { ...defaults, ...saved };
    return variantSettings[mode][device];
  }

  function updateVariantControls() {
    if (!selected) return;
    if (selected.type !== 'post') return;
    defaultOpenButtons.forEach((button) => {
      const active = (button.dataset.defaultOpen === 'true') === defaultExpanded;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    renderSurfaceMatrix();
    if (cropDialog?.open && cropDialogSurface) renderCropDialog(cropDialogSurface.mode, cropDialogSurface.device);
  }

  function leadImage() {
    const metadata = selected?.presentation || {};
    return detailFields.image?.value || metadata.images?.[0]?.src || metadata.image || '';
  }

  async function sampleEdgeColor(source) {
    if (!source) return null;
    try {
      const image = document.createElement('img');
      image.decoding = 'async';
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0, 32, 32);
      const pixels = context.getImageData(0, 0, 32, 32).data;
      let red = 0; let green = 0; let blue = 0; let count = 0;
      for (let y = 0; y < 32; y += 1) {
        for (let x = 0; x < 32; x += 1) {
          if (x > 2 && x < 29 && y > 2 && y < 29) continue;
          const index = (y * 32 + x) * 4;
          if (pixels[index + 3] < 32) continue;
          red += pixels[index]; green += pixels[index + 1]; blue += pixels[index + 2]; count += 1;
        }
      }
      if (!count) return null;
      const hex = (value) => Math.round(value / count).toString(16).padStart(2, '0');
      return `#${hex(red)}${hex(green)}${hex(blue)}`;
    } catch (_) { return null; }
  }

  function choice(field, value, label, variant, mode, device, title = '') {
    const active = String(variant[field]) === String(value);
    return `<button type="button" data-variant-field="${field}" data-value="${value}" data-mode="${mode}" data-device="${device}" aria-pressed="${active}" class="${active ? 'active' : ''}"${title ? ` title="${escapeHtml(title)}"` : ''}>${label}</button>`;
  }

  function titleChoices(variant, mode, device) {
    return `<fieldset class="surface-choice title-choice"><legend>Title + label + date</legend><div class="mini-grid cols-3">
      ${choice('titlePlacement', 'outside', 'Out', variant, mode, device, 'Title, type, and date outside image')}
      ${choice('titlePlacement', 'top', 'Top', variant, mode, device, 'Title, type, and date over image · top')}
      ${choice('titlePlacement', 'bottom', 'Bottom', variant, mode, device, 'Title, type, and date over image · bottom')}
      ${choice('titlePlacement', 'left', 'Left', variant, mode, device, 'Title, type, and date over image · left')}
      ${choice('titlePlacement', 'right', 'Right', variant, mode, device, 'Title, type, and date over image · right')}
      ${choice('titlePlacement', 'fade', 'Fade', variant, mode, device, 'Title, type, and date over a soft fade')}
    </div></fieldset>`;
  }

  function cropControls(variant, device, large = false) {
    const mode = 'shared';
    const image = leadImage();
    const background = variant.cropFill === 'match' ? variant.cropColor : '#f5f5f1';
    return `<div class="crop-workbench${large ? ' crop-workbench-large' : ''}">
      <div class="crop-frame${large ? ' crop-frame-large' : ''} aspect-${variant.cropAspect}" data-crop-editor data-mode="${mode}" data-device="${device}" tabindex="0" aria-label="Crop ${device} image. Drag or use arrow keys to reposition; scroll to zoom." title="Drag or use arrow keys to reposition. Scroll to zoom." style="background:${escapeHtml(background)}">
        <img src="${escapeHtml(image)}" alt="" draggable="false" style="transform:translate(${variant.cropX}%,${variant.cropY}%) scale(${variant.cropZoom})">
        <span class="crop-boundary" aria-hidden="true"></span>
      </div>
      <div class="crop-options">
        <div class="crop-row"><span>Frame</span>${choice('cropAspect', 'wide', '16:9', variant, mode, device)}${choice('cropAspect', 'landscape', '4:3', variant, mode, device)}</div>
        <div class="crop-row crop-zoom"><span>Zoom</span><button type="button" data-zoom-step="-.1" data-mode="${mode}" data-device="${device}" aria-label="Zoom out">−</button><input type="range" min=".5" max="3" step=".01" value="${variant.cropZoom}" data-crop-zoom data-mode="${mode}" data-device="${device}" aria-label="Crop zoom"><button type="button" data-zoom-step=".1" data-mode="${mode}" data-device="${device}" aria-label="Zoom in">+</button></div>
        <div class="crop-row"><span>Outside</span>${choice('cropFill', 'blank', 'Blank', variant, mode, device, 'Use clean page-colored space beyond the photo')}${choice('cropFill', 'match', 'Match', variant, mode, device, 'Sample and match the photo edge color')}<label class="color-pick" title="Choose matching color"><input type="color" value="${escapeHtml(variant.cropColor)}" data-crop-color data-mode="${mode}" data-device="${device}"><span style="background:${escapeHtml(variant.cropColor)}"></span></label><button type="button" class="eyedropper" data-eyedropper data-mode="${mode}" data-device="${device}" title="Pick a matching color from the screen" aria-label="Pick matching color">⌾</button></div>
        <div class="crop-actions"><button type="button" data-crop-reset data-mode="${mode}" data-device="${device}">Reset crop</button>${large ? '<span>Snaps to center and 100% zoom</span>' : `<button type="button" data-crop-expand data-mode="${mode}" data-device="${device}">Open large</button>`}</div>
      </div>
    </div>`;
  }

  function renderCropDialog(mode, device) {
    if (!cropDialog || !selected || !leadImage()) return;
    const label = device === 'mobile' ? 'Mobile' : 'Desktop';
    cropDialog.innerHTML = `<form method="dialog" class="crop-dialog-card">
      <header><div><span>Shared card · ${label}</span><strong>Crop image</strong><small>Drag the image, use arrow keys for precise moves, or scroll to zoom.</small></div><button value="close" aria-label="Close large crop editor">×</button></header>
      <div class="crop-dialog-workspace">${cropControls(variantFor(mode, device), device, true)}</div>
      <footer><span>Position snaps to center. Zoom snaps to 100%.</span><button class="button button-save" value="close">Done</button></footer>
    </form>`;
    bindCropEditors(cropDialog);
  }

  function renderSurfaceMatrix() {
    if (!surfaceMatrix || selected?.type !== 'post') return;
    const image = leadImage();
    const surfaces = [
      ['dedicated', 'desktop'],
      ['dedicated', 'mobile'],
      ['shared', 'desktop'],
      ['shared', 'mobile']
    ];
    surfaceMatrix.innerHTML = surfaces.map(([mode, device]) => {
      const variant = variantFor(mode, device);
      const crop = mode === 'shared' && image ? cropControls(variant, device) : `<p class="surface-note">${image ? 'Full image · natural ratio' : 'Add a lead image in Details'}</p>`;
      return `<section class="surface-card${previewMode === mode ? ' previewing' : ''}" data-surface="${mode}-${device}">
        <header><span><strong>${mode === 'shared' ? 'Shared card' : 'Full page'}</strong><small>${device}</small></span><button type="button" data-show-mode="${mode}" title="Show this page context in the previews">View</button></header>
        ${titleChoices(variant, mode, device)}
        ${crop}
      </section>`;
    }).join('');
    bindCropEditors(surfaceMatrix);
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function snapCenter(value, threshold = 2.5) {
    return Math.abs(value) <= threshold ? 0 : value;
  }

  function snapZoom(value, threshold = .045) {
    return Math.abs(value - 1) <= threshold ? 1 : value;
  }

  function applyVariantsToFrames(forceCollapsed = false) {
    canvas.querySelectorAll('[data-frame]').forEach((frame) => {
      if (!frame.contentDocument) return;
      applyVariantClasses(frame.contentDocument);
      if (forceCollapsed && previewMode === 'shared') {
        const card = postCardFor(frame.contentDocument);
        if (card?.matches('[data-disclosure]')) setCardOpen(card, false);
      }
    });
  }

  function updateCropPreview(mode, device) {
    const variant = variantFor(mode, device);
    document.querySelectorAll(`[data-crop-editor][data-mode="${mode}"][data-device="${device}"]`).forEach((editor) => {
      editor.classList.toggle('aspect-wide', variant.cropAspect === 'wide');
      editor.classList.toggle('aspect-landscape', variant.cropAspect === 'landscape');
      editor.style.background = variant.cropFill === 'match' ? variant.cropColor : '#f5f5f1';
      const image = editor.querySelector('img');
      if (image) image.style.transform = `translate(${variant.cropX}%,${variant.cropY}%) scale(${variant.cropZoom})`;
    });
    document.querySelectorAll(`[data-crop-zoom][data-mode="${mode}"][data-device="${device}"]`).forEach((range) => { range.value = variant.cropZoom; });
    document.querySelectorAll(`[data-crop-color][data-mode="${mode}"][data-device="${device}"]`).forEach((input) => {
      input.value = variant.cropColor;
      const swatch = input.nextElementSibling;
      if (swatch) swatch.style.background = variant.cropColor;
    });
    applyVariantsToFrames(true);
  }

  function bindCropEditors(root = surfaceMatrix) {
    root.querySelectorAll('[data-crop-editor]').forEach((editor) => {
      editor.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        const mode = editor.dataset.mode;
        const device = editor.dataset.device;
        const modeChanged = previewMode !== mode;
        previewMode = mode;
        const variant = variantFor(mode, device, true);
        const start = { x: event.clientX, y: event.clientY, cropX: variant.cropX, cropY: variant.cropY };
        editor.setPointerCapture(event.pointerId);
        editor.classList.add('dragging');
        const move = (nextEvent) => {
          const rawX = clamp(start.cropX + ((nextEvent.clientX - start.x) / editor.clientWidth) * 100, -100, 100);
          const rawY = clamp(start.cropY + ((nextEvent.clientY - start.y) / editor.clientHeight) * 100, -100, 100);
          variant.cropX = snapCenter(rawX);
          variant.cropY = snapCenter(rawY);
          editor.classList.toggle('snap-x', variant.cropX === 0);
          editor.classList.toggle('snap-y', variant.cropY === 0);
          setDirty(true);
          updateCropPreview(mode, device);
        };
        const end = () => {
          editor.classList.remove('dragging', 'snap-x', 'snap-y');
          editor.removeEventListener('pointermove', move);
          editor.removeEventListener('pointerup', end);
          editor.removeEventListener('pointercancel', end);
          if (modeChanged) {
            renderSurfaceMatrix();
            renderFrames();
          }
        };
        editor.addEventListener('pointermove', move);
        editor.addEventListener('pointerup', end);
        editor.addEventListener('pointercancel', end);
      });
      editor.addEventListener('wheel', (event) => {
        event.preventDefault();
        const mode = editor.dataset.mode;
        const device = editor.dataset.device;
        const modeChanged = previewMode !== mode;
        previewMode = mode;
        const variant = variantFor(mode, device, true);
        variant.cropZoom = snapZoom(clamp(variant.cropZoom + (event.deltaY < 0 ? .08 : -.08), .5, 3));
        setDirty(true);
        updateCropPreview(mode, device);
        if (modeChanged) {
          renderSurfaceMatrix();
          renderFrames();
        }
      }, { passive: false });
      editor.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const mode = editor.dataset.mode;
        const device = editor.dataset.device;
        const modeChanged = previewMode !== mode;
        previewMode = mode;
        const variant = variantFor(mode, device, true);
        const step = event.shiftKey ? 5 : 1;
        if (event.key === 'ArrowLeft') variant.cropX = snapCenter(clamp(variant.cropX - step, -100, 100), .75);
        if (event.key === 'ArrowRight') variant.cropX = snapCenter(clamp(variant.cropX + step, -100, 100), .75);
        if (event.key === 'ArrowUp') variant.cropY = snapCenter(clamp(variant.cropY - step, -100, 100), .75);
        if (event.key === 'ArrowDown') variant.cropY = snapCenter(clamp(variant.cropY + step, -100, 100), .75);
        editor.classList.toggle('snap-x', variant.cropX === 0);
        editor.classList.toggle('snap-y', variant.cropY === 0);
        setDirty(true);
        updateCropPreview(mode, device);
        window.setTimeout(() => editor.classList.remove('snap-x', 'snap-y'), 240);
        if (modeChanged) { renderSurfaceMatrix(); renderFrames(); }
      });
    });
  }

  function postCardFor(document) {
    return selected?.type === 'post'
      ? document.getElementById(selected.id) || document.querySelector('.post-card-full, .post-card')
      : null;
  }

  function setCardOpen(card, expanded) {
    card.dataset.open = String(expanded);
    const button = card.querySelector('[data-disclosure-button]');
    if (!button) return;
    button.setAttribute('aria-expanded', String(expanded));
    const label = button.querySelector('[data-disclosure-label]');
    const icon = button.querySelector('[data-disclosure-icon]');
    if (label) label.textContent = expanded ? button.dataset.collapseLabel : button.dataset.expandLabel;
    if (icon) icon.textContent = expanded ? '−' : '+';
  }

  function captureDraft() {
    if (!dirty) return;
    const frame = canvas.querySelector('[data-frame]');
    if (!frame?.contentDocument) return;
    const fields = fieldsFor(frame.contentDocument);
    draftContent = {
      title: fields.title?.textContent || '',
      bodyHtml: fields.body?.innerHTML || ''
    };
  }

  function renderFrames() {
    frameObserver.disconnect();
    captureDraft();
    // Reloading the previews (another view, focus mode) keeps what's been typed so far.
    if (editing && wysiwyg.isDirty()) wysiwyg.useDraft(wysiwyg.draft(), true);
    const views = visibleViews();
    canvas.className = `canvas view-count-${views.length}`;
    if (!views.length) {
      canvas.innerHTML = '<p class="empty">Turn on at least one preview.</p>';
      return;
    }
    canvas.innerHTML = views.map((key) => {
      const view = viewDefinitions[key];
      return `<article class="preview${view.phone ? ' phone' : ''}${editing ? ' editing' : ''}" data-preview="${key}"><header><span>${view.label}</span><small>${view.size}</small></header><div class="preview-body"><div class="preview-stage"><iframe title="${view.label} preview" data-frame="${key}"></iframe></div></div></article>`;
    }).join('') + '<div class="split-handle split-columns" data-split="columns" title="Drag to resize the previews. Double-click to reset." hidden></div><div class="split-handle split-rows" data-split="rows" title="Drag to resize the rows. Double-click to reset." hidden></div>';
    layoutCanvas(views);
    canvas.querySelectorAll('[data-frame]').forEach((frame) => {
      const body = frame.closest('.preview-body');
      frameObserver.observe(body);
      fitFrame(frame);
      frame.addEventListener('load', () => prepareFrame(frame));
      frame.src = previewUrl(frame.dataset.frame);
    });
  }

  function fitFrame(frame) {
    if (!frame) return;
    const view = viewDefinitions[frame.dataset.frame];
    const stage = frame.parentElement;
    const body = stage.parentElement;
    const padding = focusMode ? 0 : 14;
    const availableWidth = Math.max(1, body.clientWidth - padding);
    const availableHeight = Math.max(1, body.clientHeight - padding);
    // Focus mode: a desktop preview is 16:10, 16:9, or Full (the page at the size of its
    // space). Previews are shrunk to fit but never enlarged, so every size shows at the
    // same zoom: one CSS pixel of the page is one CSS pixel of this window.
    let { width, height } = view;
    if (focusMode && !view.phone) ({ width, height } = focusSize === 'full' ? { width: availableWidth, height: availableHeight } : desktopRatios[focusSize] || view);
    const scale = Math.min(availableWidth / width, availableHeight / height, 1);
    stage.style.width = `${width * scale}px`;
    stage.style.height = `${height * scale}px`;
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    frame.style.transform = `scale(${scale})`;
  }

  function injectFrameStyle(document) {
    let style = document.querySelector('#studio-edit-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'studio-edit-style';
      style.textContent = `[data-studio-field][contenteditable="true"]{cursor:text!important;border-radius:2px;outline:1px dashed #0c857d99!important;outline-offset:5px}[data-studio-field][contenteditable="true"]:focus{outline:3px solid #0c857d!important;outline-offset:5px}.post-body[contenteditable="true"]{min-height:100px}.studio-selectable-post{cursor:pointer!important;transition:outline-color .12s}.studio-selectable-post:hover{outline:3px solid #0c857d!important;outline-offset:3px}`;
      document.head.append(style);
    }
  }

  function fieldsFor(document) {
    if (selected.type === 'post') {
      const card = postCardFor(document);
      const titles = Array.from(card?.querySelectorAll('.post-lead') || []);
      return {
        title: titles.find((element) => {
          const block = element.closest('.post-title-block');
          return !block || document.defaultView.getComputedStyle(block).display !== 'none';
        }) || titles[0] || null,
        body: card?.querySelector('.post-body') || null
      };
    }
    // About saves its text to studioContent.json; every other page is edited on the page
    // itself (wysiwyg.js), straight into its template.
    if (selected.id === 'about') return { title: null, body: document.querySelector('.about-page') };
    return { title: null, body: null };
  }

  function prepareFrame(frame) {
    const document = frame.contentDocument;
    if (!document) return;
    const view = viewDefinitions[frame.dataset.frame];
    document.documentElement.dataset.theme = view.theme;
    injectFrameStyle(document);
    applyVariantClasses(document);
    if (editing) {
      const body = fieldsFor(document).body;
      if (body && !legacyBase) legacyBase = wysiwyg.hash(body.innerHTML);
    }
    if (draftContent) {
      const fields = fieldsFor(document);
      // A restored draft goes back only if the saved text is still what it was written on.
      if (draftContent.base && (!fields.body || wysiwyg.hash(fields.body.innerHTML) !== draftContent.base)) {
        draftContent = null;
      } else {
        if (fields.title) fields.title.textContent = draftContent.title;
        if (fields.body) fields.body.innerHTML = draftContent.bodyHtml;
        if (draftContent.base) {
          draftContent = { title: draftContent.title, bodyHtml: draftContent.bodyHtml };
          setDirty(true);
          showToast('Your unsaved draft is back. Revert throws it away.');
        }
      }
    }
    if (!editing) {
      const writable = wysiwyg.editableCount(document) > 0 || Boolean(fieldsFor(document).body);
      setEnabled(editButton, writable, 'Nothing on this page can be written on the page. Use Inspect to edit its code.');
    }
    document.addEventListener('selectionchange', () => scheduleCount(frame));
    document.addEventListener('input', () => scheduleCount(frame));
    document.addEventListener('keydown', (event) => {
      if (saveShortcut(event)) return;
      if (event.key === 'Escape' && focusMode) setFocus(false);
    });
    scheduleCount(frame);
    document.querySelectorAll('a').forEach((link) => link.addEventListener('click', (event) => {
      if (editing) { event.preventDefault(); return; }
      const url = new URL(link.href, window.location.origin);
      if (url.origin !== window.location.origin) return;
      const match = items.find((item) => item.url === url.pathname);
      if (match) { event.preventDefault(); selectItem(match); }
    }));
    if (selected.type === 'view') {
      document.querySelectorAll('.post-card[id]').forEach((card) => {
        const match = items.find((item) => item.type === 'post' && item.id === card.id);
        if (!match) return;
        card.classList.add('studio-selectable-post');
        card.addEventListener('click', (event) => {
          if (editing || event.target.closest('a, button, input, select')) return;
          event.preventDefault();
          selectItem(match, { previewMode: 'shared' });
        });
      });
    }
    if (editing) {
      enableEditing(frame);
      wysiwyg.enable(frame);
    }
    bindInspector(frame);
    restoreFrameView(frame);
  }

  function applyVariantClasses(document) {
    const card = postCardFor(document);
    if (!card?.classList.contains('post-card-photo')) return;
    const prefixes = ['post-title-desktop-', 'post-title-mobile-', 'post-fit-desktop-', 'post-fit-mobile-', 'post-crop-desktop-', 'post-crop-mobile-', 'post-shape-desktop-', 'post-shape-mobile-', 'post-crop-aspect-desktop-', 'post-crop-aspect-mobile-', 'post-crop-fill-desktop-', 'post-crop-fill-mobile-'];
    Array.from(card.classList).forEach((name) => {
      if (prefixes.some((prefix) => name.startsWith(prefix))) card.classList.remove(name);
    });
    ['desktop', 'mobile'].forEach((device) => {
      const variant = variantFor(previewMode, device);
      card.classList.add(`post-title-${device}-${variant.titlePlacement}`);
      card.classList.add(`post-crop-aspect-${device}-${variant.cropAspect}`);
      card.classList.add(`post-crop-fill-${device}-${variant.cropFill}`);
      card.style.setProperty(`--crop-${device}-x`, `${variant.cropX}%`);
      card.style.setProperty(`--crop-${device}-y`, `${variant.cropY}%`);
      card.style.setProperty(`--crop-${device}-zoom`, variant.cropZoom);
      card.style.setProperty(`--crop-${device}-color`, variant.cropColor);
    });
    if (previewMode === 'shared' && card.matches('[data-disclosure]')) setCardOpen(card, defaultExpanded);
  }

  function enableEditing(frame) {
    const document = frame.contentDocument;
    const fields = fieldsFor(document);
    Object.entries(fields).forEach(([key, element]) => {
      if (!element) return;
      element.dataset.studioField = key;
      element.contentEditable = 'true';
      element.spellcheck = true;
      element.addEventListener('focus', () => { activeFrame = frame; });
      element.addEventListener('input', () => {
        synchronizeField(key, element, frame);
        setDirty(true);
      });
    });
    document.addEventListener('selectionchange', () => {
      const selection = frame.contentWindow.getSelection();
      if (!selection || !selection.rangeCount) return;
      const node = selection.anchorNode;
      const element = node?.nodeType === 1 ? node : node?.parentElement;
      if (element?.closest?.('[data-studio-field]')) {
        activeFrame = frame;
        activeRange = selection.getRangeAt(0).cloneRange();
        if (lastEditTarget !== 'legacy') { lastEditTarget = 'legacy'; updateToolbar(); }
      }
    });
  }

  // ---- Word and character count: the page's main content, and the selection ----
  let countTimer = null;
  let countFrame = null;
  const countWords = (text) => (text.match(/\S+/g) || []).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  const countCharacters = (text) => text.replace(/​/g, '').replace(/\s+/g, ' ').trim().length;
  const counted = (value, word) => `${value.toLocaleString()} ${word}${value === 1 ? '' : 's'}`;

  function scheduleCount(frame) {
    countFrame = frame || countFrame;
    clearTimeout(countTimer);
    countTimer = setTimeout(updateCount, 200);
  }

  function updateCount() {
    const frame = countFrame?.isConnected && countFrame.contentDocument?.body ? countFrame : canvas.querySelector('[data-frame]');
    const document = frame?.contentDocument;
    if (!document?.body) { counter.textContent = ''; return; }
    const all = (document.querySelector('main') || document.body).innerText || '';
    const selection = frame.contentWindow.getSelection();
    const picked = selection && !selection.isCollapsed ? selection.toString() : '';
    counter.innerHTML = `<span>${counted(countWords(all), 'word')} · ${counted(countCharacters(all), 'character')}</span>`
      + (picked ? `<span class="counter-selected">Selected: ${counted(countWords(picked), 'word')} · ${counted(countCharacters(picked), 'character')}</span>` : '');
  }

  function synchronizeField(key, source, sourceFrame) {
    if (key === 'title') {
      source.closest('.post-card')?.querySelectorAll('.post-lead').forEach((title) => {
        if (title !== source) title.textContent = source.textContent;
      });
    }
    canvas.querySelectorAll('[data-frame]').forEach((frame) => {
      if (frame === sourceFrame || !frame.contentDocument) return;
      if (key === 'title') {
        const card = postCardFor(frame.contentDocument);
        card?.querySelectorAll('.post-lead').forEach((title) => { title.textContent = source.textContent; });
      } else {
        const target = frame.contentDocument.querySelector(`[data-studio-field="${key}"]`);
        if (target) target.innerHTML = source.innerHTML;
      }
    });
    if (key === 'title') {
      titleElement.textContent = source.textContent.trim();
      selected.title = source.textContent.trim();
      renderLibrary(search.value);
    }
  }

  // Edit mode reloads the previews with the page's scripts off (see previewUrl), then makes
  // every writable part of the page editable.
  function toggleEditing() {
    if (editing && dirty) {
      // Stopping keeps the unsaved writing as a draft; it comes back with Edit.
      const kept = writeDraft();
      if (!kept && !window.confirm('Stop editing and throw away your unsaved changes?')) return;
      if (kept) showToast('Draft kept. Click Edit to continue it, or Revert to throw it away.');
    }
    editing = !editing;
    if (editing && inspecting) setInspect(false);
    legacyBase = null;
    if (!editing) {
      wysiwyg.reset();
      draftContent = null;
      setDirty(false);
    } else {
      const stored = readDraft();
      if (stored?.page) wysiwyg.useDraft(stored.page);
      if (stored?.legacy) draftContent = { ...stored.legacy };
    }
    editButton.textContent = editing ? 'Stop editing' : 'Edit';
    formatbar.hidden = !editing;
    contextBar.hidden = !editing;
    renderContext({ kind: 'none' });
    photoPop.hidden = true;
    rememberFrameViews();
    renderFrames();
    setState(editing ? 'Editing' : 'Saved locally', 'good');
  }

  // The bar under the toolbar: what's selected on the page, and what can be done with it.
  function renderContext(info) {
    if (info.kind !== 'none') lastEditTarget = 'page';
    const button = (act, label, title = '', disabled = false, pressed = false) => `<button type="button" data-act="${act}"${title ? ` title="${escapeHtml(title)}"` : ''}${disabled ? ' disabled' : ''}${pressed ? ' aria-pressed="true"' : ''}>${label}</button>`;
    lastContext = info;
    const parts = [];
    if (info.kind === 'none') {
      parts.push('<span class="context-hint">Click any outlined part of the page to write in it. The orange box is what\'s selected, and its name shows on the page. Orange-underlined parts come from code or data.</span>');
    } else if (info.kind === 'data') {
      parts.push('<span class="context-label">Data text</span><span class="context-hint">Saves to its JSON data file. One line, plain text.</span>');
    } else {
      parts.push(`<span class="context-label" title="${escapeHtml(info.file)}">${escapeHtml(info.file.replace(/^src\//, ''))}</span>`);
      if (info.path.length) {
        // Outermost box first, the selected one highlighted. Click a name to select that box.
        const crumbs = info.path.map((name, index) => (index === info.pathIndex
          ? `<b class="crumb current">${escapeHtml(name)}</b>`
          : `<button type="button" class="crumb" data-act="pick-${index}" data-crumb="${index}" title="Select ${escapeHtml(name)}">${escapeHtml(name)}</button>`));
        parts.push(`<span class="context-path" title="Boxes from the outside in. Click one to select it."><span class="crumb root">${escapeHtml(info.regionName)}</span>${crumbs.map((crumb) => `<i>›</i>${crumb}`).join('')}</span>`);
      }
      if (info.block) {
        // In columns, ↑ and ↓ go on into the column before or after; ← and → go across.
        const inColumn = info.column && !info.column.whole;
        const upTitle = inColumn ? 'Move up. From the top of a column it goes to the end of the column before, or above the columns.' : 'Move up';
        const downTitle = inColumn ? 'Move down. From the end of a column it goes to the top of the next, or below the columns.' : 'Move down';
        const across = info.column
          ? `${button('colPrev', '←', info.column.whole ? 'Swap this column with the one on its left' : 'Move to the column on the left', info.column.index <= 0)}${button('colNext', '→', info.column.whole ? 'Swap this column with the one on its right' : 'Move to the column on the right', info.column.index >= info.column.count - 1)}`
          : '';
        parts.push(`<span class="context-group"><b>${escapeHtml(info.block)}</b>${button('up', '↑', upTitle, !info.canMoveUp)}${button('down', '↓', downTitle, !info.canMoveDown)}${across}${button('duplicate', 'Duplicate')}${button('delete', 'Delete')}</span>`);
      }
      if (info.single) {
        parts.push(`<span class="context-group"><b>${escapeHtml(info.regionName)}</b>${button('op-insertAfter', '+ Paragraph after')}${button('op-duplicate', 'Duplicate')}${button('op-remove', 'Delete')}</span>`);
      }
      if (info.image) {
        const sizing = info.image.sizable
          ? `<label class="context-range" title="Width as a share of the column. You can also drag the photo's corner. Phones show photos full width.">Width <input type="range" min="15" max="100" step="5" value="${info.image.width}" data-context-input="photoWidth"><output data-photo-width>${info.image.width}%</output></label>${['left', 'center', 'right'].map((side) => button(`align-${side}`, side[0].toUpperCase() + side.slice(1), info.image.width >= 100 ? 'Narrow the photo first' : `Align the photo ${side}`, info.image.width >= 100, info.image.align === side)).join('')}`
          : '<span class="context-hint">In a photo row, the row sets the size.</span>';
        const kind = info.image.video ? 'video' : 'photo';
        parts.push(`<span class="context-group"><b>${info.image.video ? 'Video' : 'Photo'}</b><input type="text" data-context-input="alt" value="${escapeHtml(info.image.alt)}" placeholder="Describe the ${kind}" aria-label="${info.image.video ? 'Video' : 'Photo'} description">${captionButtons(info.image, button)}${sizing}${button('replacePhoto', 'Replace…')}${button('removeImage', 'Remove')}</span>`);
      }
      if (info.space) {
        const range = `<input type="range" min="0" max="200" step="1" value="${Math.min(200, info.space.size)}" data-context-input="space" aria-label="Space in px">`;
        const number = `<input type="number" min="0" max="400" step="1" value="${info.space.size}" data-context-input="space" aria-label="Space in px">`;
        parts.push(`<span class="context-group"><b>Space</b><label class="context-range" title="The gap above the ${escapeHtml(info.space.below.toLowerCase())}. Drag the handle on the page too. Within 3 px of the page's own spacing it goes back to that.">${range}${number} px</label>${button('spaceDefault', 'Default', `The page's own spacing, ${info.space.natural} px`, !info.space.set)}<span class="context-hint">Type to start a paragraph here.</span></span>`);
      }
      if (info.columns) {
        const presets = info.columns.count === 2
          ? `${button('cols-1-1', '½ ½', 'Two equal columns')}${button('cols-2-1', '⅔ ⅓', 'Wide left column')}${button('cols-1-2', '⅓ ⅔', 'Wide right column')}`
          : info.columns.count === 3 ? button('cols-1-1-1', '⅓ ⅓ ⅓', 'Three equal columns') : '';
        parts.push(`<span class="context-group"><b>Columns</b>${presets}${button('cols-add', '+ Column')}${button('cols-remove', '− Column', 'Remove the last column', info.columns.count <= 2)}${button('cols-unwrap', 'One column', 'Put the columns\' contents back in one full-width column')}</span>`);
      }
      if (info.link) {
        parts.push(`<span class="context-group"><b>Link</b><input type="text" data-context-input="href" value="${escapeHtml(info.link.href)}" placeholder="https://… or /page/" aria-label="Link address">${button('openLink', 'Open ↗')}${button('unlink', 'Unlink')}</span>`);
      }
      if (info.chip) {
        parts.push(`<span class="context-group"><b>Code</b><code title="${escapeHtml(info.chip.source)}">${escapeHtml(info.chip.source)}</code>${info.chip.data ? button('chipText', 'Edit text', 'Change this text in its data file') : ''}${button('removeChip', 'Remove', 'Remove it; you can type your own text in its place')}</span>`);
      }
    }
    contextBar.innerHTML = parts.join('');
    updateToolbar();
    showPhotoPop(info);
  }

  // Buttons that can't do anything where you are are greyed out, with the reason on hover.
  function setEnabled(element, enabled, why) {
    if (!element) return;
    if (element.dataset.baseTitle === undefined) element.dataset.baseTitle = element.title || '';
    element.disabled = !enabled;
    const base = element.dataset.baseTitle;
    element.title = enabled ? base : [base, why].filter(Boolean).join(' · ');
  }

  function updateToolbar() {
    const info = lastContext || { kind: 'none' };
    const page = editing && lastEditTarget === 'page' && info.kind === 'region';
    const data = editing && lastEditTarget === 'page' && info.kind === 'data';
    const legacy = editing && lastEditTarget === 'legacy' && Boolean(activeRange);
    const text = page || legacy;
    const why = data ? 'Plain text here: it saves to a data file' : 'Click in the page text first';
    formatbar.querySelectorAll('[data-command], [data-block], [data-link]').forEach((button) => setEnabled(button, text, why));
    setEnabled(formatbar.querySelector('[data-inline-image]'), text, 'Click where the photo goes first');
    setEnabled(formatbar.querySelector('[data-key-chip]'), page && info.bcv2, page ? 'Only on the BCv2 guide' : 'Click in the BCv2 guide text first');
    const add = formatbar.querySelector('[data-add-block]');
    setEnabled(add, page, 'Click a part of the page first');
    add.options[0].textContent = page && info.addAfter ? `Add after ${info.addAfter}${info.addAfter.endsWith('…') ? '' : '…'}` : 'Add…';
    add.querySelector('option[value="section"]').disabled = !(page && info.bcv2Any);
    setEnabled(formatbar.querySelector('[data-details]'), selected?.type === 'post', 'Only articles and projects have details');
  }

  function restoreSelection() {
    if (!activeFrame?.contentDocument) return null;
    const selection = activeFrame.contentWindow.getSelection();
    if (activeRange) {
      selection.removeAllRanges();
      selection.addRange(activeRange);
    }
    return activeFrame.contentDocument;
  }

  function runCommand(command, value) {
    if (lastEditTarget === 'page' && wysiwyg.hasSelection()) {
      // The on-page editor sees the change through the page's input event.
      const page = wysiwyg.restoreSelection();
      // Each button is one step for undo.
      if (page) wysiwyg.step(() => page.execCommand(command, false, value));
      return;
    }
    const document = restoreSelection();
    if (!document) { showToast('Click inside the text first.'); return; }
    document.execCommand(command, false, value);
    const editable = document.querySelector('[data-studio-field="body"]:focus') || document.activeElement?.closest?.('[data-studio-field]');
    if (editable) {
      synchronizeField(editable.dataset.studioField, editable, activeFrame);
      setDirty(true);
    }
  }

  async function fileData(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function upload(file) {
    setState('Uploading image…', 'busy');
    const result = await api('/api/upload', {
      method: 'POST',
      body: JSON.stringify({ name: file.name, data: await fileData(file), slug: selected.id })
    });
    setState('Image added · save when ready', 'busy');
    return result.path;
  }

  function activePayload() {
    const firstFrame = canvas.querySelector('[data-frame]');
    if (!firstFrame?.contentDocument) throw new Error('The preview is still loading.');
    const fields = fieldsFor(firstFrame.contentDocument);
    if (!fields.body) throw new Error('This page does not have an editable content area.');
    const presentation = Object.fromEntries(Object.entries(detailFields).map(([key, field]) => [key, field.value.trim()]));
    presentation.variants = variantSettings;
    presentation.defaultExpanded = defaultExpanded;
    return {
      type: selected.type,
      id: selected.id,
      title: fields.title ? fields.title.textContent.trim() : selected.title,
      bodyHtml: wysiwyg.cleanLegacy(fields.body.innerHTML.trim()),
      presentation
    };
  }

  // Saves on-page edits (into templates and data files) and post or About fields
  // (into studioContent.json). Edit mode stays on.
  async function save() {
    try {
      setState('Saving and rebuilding…', 'busy');
      saveButton.disabled = true;
      if (wysiwyg.isDirty()) await wysiwyg.save();
      if (legacyDirty && (selected.type === 'post' || selected.id === 'about')) {
        await api('/api/save', { method: 'POST', body: JSON.stringify(activePayload()) });
      }
      draftContent = null;
      clearDraft();
      legacyBase = null;
      setDirty(false);
      showToast('Saved. Every preview now uses the new version.');
      refreshChangeCount();
      await refreshSite(false);
      const refreshed = items.find((item) => item.id === selected.id);
      if (refreshed) selected = refreshed;
      renderLibrary(search.value);
      populateDetails();
      rememberFrameViews();
      renderFrames();
    } catch (error) {
      saveButton.disabled = false;
      setState('Save failed', 'bad');
      showToast(error.message);
    }
  }

  async function moveItem(itemId, direction) {
    const movingItem = items.find((item) => item.id === itemId);
    if (movingItem?.type !== 'post') return;
    if (dirty) { showToast('Save this post before changing its position.'); return; }
    try {
      setState('Reordering and rebuilding…', 'busy');
      library.querySelectorAll('[data-move-item]').forEach((button) => { button.disabled = true; });
      await api('/api/reorder', { method: 'POST', body: JSON.stringify({ id: itemId, direction }) });
      const selectedId = selected?.id;
      await refreshSite(false);
      selected = items.find((item) => item.id === selectedId) || selected;
      if (selected?.id === itemId) previewMode = 'shared';
      variantSettings = JSON.parse(JSON.stringify(selected.presentation?.variants || variantSettings));
      defaultExpanded = Boolean(selected.presentation?.defaultExpanded);
      renderLibrary(search.value);
      updateVariantControls();
      renderFrames();
      setState('Order saved locally', 'good');
      showToast(`Moved ${direction === 'up' ? 'earlier' : 'later'} on the shared page.`);
    } catch (error) {
      setState('Reorder failed', 'bad');
      showToast(error.message);
      renderLibrary(search.value);
    }
  }

  function changeVariant(mode, device, field, value, forceCollapsed = false) {
    const modeChanged = previewMode !== mode;
    previewMode = mode;
    const variant = variantFor(mode, device, true);
    variant[field] = ['cropX', 'cropY', 'cropZoom'].includes(field) ? Number(value) : value;
    setDirty(true);
    updateVariantControls();
    if (modeChanged) renderFrames();
    else applyVariantsToFrames(forceCollapsed);
  }

  function showMode(mode) {
    if (previewMode === mode) return;
    previewMode = mode;
    updateVariantControls();
    renderFrames();
  }

  function resetCrop(mode, device) {
    const modeChanged = previewMode !== mode;
    previewMode = mode;
    const variant = variantFor(mode, device, true);
    variant.cropAspect = device === 'mobile' ? 'landscape' : 'wide';
    variant.cropX = 0;
    variant.cropY = 0;
    variant.cropZoom = 1;
    setDirty(true);
    updateVariantControls();
    if (modeChanged) renderFrames();
    else applyVariantsToFrames(true);
    showToast(`${device === 'mobile' ? 'Mobile' : 'Desktop'} crop reset.`);
  }

  function openCropDialog(mode, device) {
    const modeChanged = previewMode !== mode;
    previewMode = mode;
    if (modeChanged) {
      updateVariantControls();
      renderFrames();
    }
    cropDialogSurface = { mode, device };
    renderCropDialog(mode, device);
    cropDialog.showModal();
    cropDialog.querySelector('[data-crop-editor]')?.focus();
  }

  async function refreshSite(selectInitial = true) {
    site = await api('/api/site', { method: 'GET' });
    items = [
      { id: 'home', type: 'view', group: 'home', kind: 'Site', title: 'Home', url: '/' },
      { id: 'projectsIndex', type: 'view', group: 'home', kind: 'Site', title: 'Projects page', url: '/projects/' },
      { id: 'openSourceIndex', type: 'view', group: 'home', kind: 'Site', title: 'Open source page', url: '/open-source/' },
      ...site.posts,
      ...site.pages
    ];
    picker.innerHTML = items.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(groupLabel(item.group))} · ${escapeHtml(item.title)}</option>`).join('');
    if (selected) picker.value = selected.id;
    branchElement.textContent = `${site.status.branch || 'Git'} · ${site.status.changes} changed file${site.status.changes === 1 ? '' : 's'}`;
    if (selectInitial) selectItem(items[0]);
  }

  // ---- Inspect and code panel ----
  // Inspect: click an element in a preview, the server finds the source line that made it.
  // The code panel edits any text file in src/, then rebuilds and reloads the previews.

  const shell = document.querySelector('.studio-shell');
  const inspectButton = document.querySelector('[data-inspect]');
  const codeButton = document.querySelector('[data-open-code]');
  const codePanel = document.querySelector('[data-code-panel]');
  const codePath = document.querySelector('[data-code-path]');
  const codeText = document.querySelector('[data-code-text]');
  const codeGutter = document.querySelector('[data-code-gutter]');
  const codeSave = document.querySelector('[data-code-save]');
  const codeFind = document.querySelector('[data-code-find]');
  const codeResults = document.querySelector('[data-code-results]');
  const codeHint = document.querySelector('[data-code-hint]');
  const codeInsert = document.querySelector('[data-code-insert]');
  const codePhotoButton = document.querySelector('[data-code-photo]');
  const codePhotoFile = document.querySelector('[data-code-photo-file]');
  const lineHeight = 18;
  const inspectedDocuments = new WeakSet();
  let inspecting = false;
  let code = { path: '', hash: '', readOnly: false, dirty: false };
  let gutterLines = 0;
  let findResults = [];
  let hintTargets = { alternatives: [], styles: [] };
  let pendingView = null;

  const snippets = [
    { group: 'Any page', label: 'Paragraph', text: '<p>Text</p>' },
    { group: 'Any page', label: 'Heading', text: '<h3>Heading</h3>' },
    { group: 'Any page', label: 'Bullet list', text: '<ul>\n  <li>Item</li>\n  <li>Item</li>\n</ul>' },
    { group: 'Any page', label: 'Link', text: '<a href="/">link text</a>' },
    { group: 'Any page', label: 'Note box', text: '<section class="update-card">\n  <h2>Title</h2>\n  <p>Text</p>\n</section>' },
    { group: 'Any page', label: 'Photo row (two photos)', text: '<div class="gallery">\n  <div class="gallery-row">\n    <figure style="--ar: 1.333">\n      <img src="/assets/images/posts/…" width="1400" height="1050" alt="Describe the photo" loading="lazy" decoding="async">\n    </figure>\n    <figure style="--ar: 1.333">\n      <img src="/assets/images/posts/…" width="1400" height="1050" alt="Describe the photo" loading="lazy" decoding="async">\n    </figure>\n  </div>\n</div>' },
    { group: 'BCv2 guide', label: 'Collapsible section', text: '<details class="bcv2-section" id="new-section">\n  <summary>\n    <span class="bcv2-section-title">Section title</span>\n  </summary>\n  <p>Text</p>\n</details>' },
    { group: 'BCv2 guide', label: 'Button name (key)', text: '{{ key("MODE") }}' },
    { group: 'BCv2 guide', label: 'Silkscreen label', text: '{{ silk("POWER") }}' },
    { group: 'BCv2 guide', label: 'Spec chip', text: '<li>Spec</li>' }
  ];
  codeInsert.innerHTML = '<option value="">Insert…</option>' + [...new Set(snippets.map((snippet) => snippet.group))].map((group) => `<optgroup label="${escapeHtml(group)}">${snippets.map((snippet, index) => snippet.group === group ? `<option value="${index}">${escapeHtml(snippet.label)}</option>` : '').join('')}</optgroup>`).join('');

  function showCodePanel(open) {
    codePanel.hidden = !open;
    shell.classList.toggle('code-open', open);
  }

  function setInspect(next) {
    inspecting = next;
    inspectButton.setAttribute('aria-pressed', String(inspecting));
    canvas.querySelectorAll('[data-frame]').forEach((frame) => {
      const document = frame.contentDocument;
      if (!document) return;
      document.documentElement.classList.toggle('studio-inspecting', inspecting);
      if (!inspecting) document.querySelectorAll('.studio-inspect-hover, .studio-inspect-picked').forEach((node) => node.classList.remove('studio-inspect-hover', 'studio-inspect-picked'));
    });
    if (inspecting) showToast('Click anything in a preview to open its code.');
  }

  function cleanClasses(element) {
    return (element.getAttribute('class') || '').split(/\s+/).filter((name) => name && !name.startsWith('studio-'));
  }

  function ownText(element) {
    return Array.from(element.childNodes)
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent.replace(/\s+/g, ' ').trim())
      .filter((text) => text.length >= 3)
      .sort((a, b) => b.length - a.length);
  }

  function firstText(element) {
    const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      if (text.length >= 8) return text;
    }
    return '';
  }

  // Most specific first: the element's own text and attributes, then its ancestors'.
  // Class names come after any text (a macro's class would win over the sentence using it),
  // and short text ("MODE") matches too many places, so it goes last.
  function inspectCandidates(element) {
    const document = element.ownerDocument;
    const strong = [];
    const classNames = [];
    const weak = [];
    for (let node = element, depth = 0; node && node.nodeType === 1 && node !== document.body && depth < 8; node = node.parentElement, depth += 1) {
      const texts = ownText(node);
      texts.slice(0, 2).forEach((text) => {
        const twins = Array.from(document.body.querySelectorAll(node.tagName)).filter((other) => ownText(other)[0] === texts[0]);
        (text.length >= 8 ? strong : weak).push({ type: 'text', value: text.slice(0, 200), ordinal: Math.max(0, twins.indexOf(node)) });
      });
      ['alt', 'title', 'aria-label', 'placeholder'].forEach((name) => {
        const value = node.getAttribute(name);
        if (value && value.trim().length >= 3) strong.push({ type: 'text', value: value.trim().slice(0, 200) });
      });
      if (node.id) strong.push({ type: 'id', value: node.id });
      ['src', 'href'].forEach((name) => {
        const value = node.getAttribute(name);
        if (value && !value.startsWith('#') && !value.startsWith('javascript:')) strong.push({ type: 'asset', value });
      });
      if (depth === 0 && !texts.length) {
        const image = node.querySelector('img[alt]');
        if (image?.alt) strong.push({ type: 'text', value: image.alt.slice(0, 200) });
        const text = firstText(node);
        if (text) strong.push({ type: 'text', value: text.slice(0, 200) });
      }
      const classes = cleanClasses(node);
      if (classes.length) classNames.push({ type: 'class', value: classes.join(' ') });
    }
    return [...strong, ...classNames, ...weak];
  }

  function describeElement(element) {
    const classes = cleanClasses(element);
    return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${classes.length ? `.${classes.slice(0, 2).join('.')}` : ''}`;
  }

  function bindInspector(frame) {
    const document = frame.contentDocument;
    if (!document || inspectedDocuments.has(document)) return;
    inspectedDocuments.add(document);
    const style = document.createElement('style');
    style.textContent = 'html.studio-inspecting,html.studio-inspecting *{cursor:crosshair!important}.studio-inspect-hover{outline:2px solid #ff8a3d!important;outline-offset:-2px!important}.studio-inspect-picked{outline:2px dashed #ff8a3d!important;outline-offset:-2px!important}';
    document.head.append(style);
    document.documentElement.classList.toggle('studio-inspecting', inspecting);
    let hovered = null;
    const clearHover = () => { hovered?.classList.remove('studio-inspect-hover'); hovered = null; };
    document.addEventListener('mouseover', (event) => {
      if (!inspecting) return;
      const target = event.target.closest?.('body *') || null;
      if (target === hovered) return;
      clearHover();
      hovered = target;
      hovered?.classList.add('studio-inspect-hover');
    }, true);
    document.addEventListener('mouseout', (event) => { if (!event.relatedTarget) clearHover(); }, true);
    document.addEventListener('click', (event) => {
      if (!inspecting) return;
      event.preventDefault();
      event.stopPropagation();
      const target = event.target.closest?.('body *');
      if (target) inspectElement(target, frame);
    }, true);
  }

  async function inspectElement(element, frame) {
    canvas.querySelectorAll('[data-frame]').forEach((other) => other.contentDocument?.querySelectorAll('.studio-inspect-picked').forEach((node) => node.classList.remove('studio-inspect-picked')));
    element.classList.add('studio-inspect-picked');
    const label = describeElement(element);
    try {
      setState('Finding the code…', 'busy');
      const result = await api('/api/source/locate', {
        method: 'POST',
        body: JSON.stringify({ page: frame.contentWindow.location.pathname, candidates: inspectCandidates(element), classes: cleanClasses(element) })
      });
      setDirty(dirty);
      if (!result.path) {
        showCodePanel(true);
        renderHint(null, result.styles, label);
        showToast('No code matched that element. Click its parent, or search the code.');
        return;
      }
      if (await openSource(result.path, result)) renderHint(result, result.styles, label);
    } catch (error) {
      setState('Inspect failed', 'bad');
      showToast(error.message);
    }
  }

  function renderHint(result, styles = [], label = '') {
    const parts = [];
    if (label) parts.push(`<div>Picked <b>${escapeHtml(label)}</b>${result?.path ? ` · line ${result.line} of ${escapeHtml(result.path)}${result.readOnly ? ' (read only)' : ''}` : ''}</div>`);
    if (result?.alternatives?.length) parts.push(`<div>Also matches: ${result.alternatives.map((hit, index) => `<button type="button" data-jump="alternatives-${index}">${escapeHtml(hit.path.replace(/^src\//, ''))}:${hit.line}</button>`).join(' ')}</div>`);
    if (styles?.length) parts.push(`<div>Styles: ${styles.map((rule, index) => `<button type="button" data-jump="styles-${index}">${escapeHtml(rule.selector)} · ${escapeHtml(rule.path.split('/').pop())}:${rule.line}</button>`).join(' ')}</div>`);
    codeHint.innerHTML = parts.join('') || 'No match.';
    hintTargets = { alternatives: result?.alternatives || [], styles: styles || [] };
  }

  async function openSource(path, range = null, keepHint = false) {
    if (code.dirty && code.path !== path && !window.confirm(`Discard your unsaved changes to ${code.path}?`)) return false;
    if (code.path !== path && !keepHint) codeHint.textContent = 'Turn on Inspect and click anything in a preview, or search above.';
    if (code.path !== path || !code.dirty) {
      const result = await api('/api/source/read', { method: 'POST', body: JSON.stringify({ path }) });
      code = { path: result.path, hash: result.hash, readOnly: result.readOnly, dirty: false };
      codeText.value = result.content;
      codeText.readOnly = result.readOnly;
      codePath.textContent = `${result.path}${result.readOnly ? ' (read only)' : ''}`;
      codeSave.disabled = true;
      gutterLines = 0;
    }
    showCodePanel(true);
    renderGutter();
    updateRevert();
    if (range && Number.isFinite(range.start)) selectCode(range.start, range.end);
    return true;
  }

  function renderGutter() {
    const lines = codeText.value.split('\n').length;
    if (lines !== gutterLines) {
      gutterLines = lines;
      codeGutter.textContent = Array.from({ length: lines }, (_, index) => index + 1).join('\n') + '\n\n';
    }
    codeGutter.scrollTop = codeText.scrollTop;
  }

  function selectCode(start, end) {
    codeText.focus({ preventScroll: true });
    codeText.setSelectionRange(start, end);
    const before = codeText.value.slice(0, start);
    const line = before.split('\n').length;
    const column = start - (before.lastIndexOf('\n') + 1);
    codeText.scrollTop = Math.max(0, (line - 1) * lineHeight - codeText.clientHeight / 3);
    codeText.scrollLeft = Math.max(0, column * 7.2 - 60);
    renderGutter();
  }

  function markCodeDirty() {
    if (!code.path || code.readOnly) return;
    code.dirty = true;
    codeSave.disabled = false;
    setState('Unsaved code changes', 'busy');
    renderGutter();
    updateRevert();
  }

  function updateRevert() {
    revertButton.disabled = !(dirty || code?.dirty || readDraft());
  }

  function insertCode(text) {
    if (!code.path || code.readOnly) { showToast('Open a file you can edit first, then put the cursor where it goes.'); return; }
    const value = codeText.value;
    const start = codeText.selectionStart;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = value.indexOf('\n', start);
    const beforeCursor = value.slice(lineStart, start);
    let indent = beforeCursor.match(/^\s*/)[0];
    let lead = '';
    if (!value.slice(lineStart, lineEnd < 0 ? value.length : lineEnd).trim()) {
      // On a blank line, line up with the code above.
      const previous = value.slice(0, lineStart).split('\n').reverse().find((line) => line.trim());
      indent = previous ? previous.match(/^\s*/)[0] : '';
      lead = indent.slice(beforeCursor.length);
    }
    const body = lead + text.split('\n').join(`\n${indent}`);
    codeText.focus();
    if (!document.execCommand('insertText', false, body)) codeText.setRangeText(body, start, codeText.selectionEnd, 'end');
    markCodeDirty();
  }

  function photoSnippet(images) {
    const sources = images.filter((image) => image.type?.startsWith('video/'));
    if (sources.length) {
      // A video plays like a GIF: muted, looping, inline on phones.
      const poster = images.find((image) => image.poster);
      const figureClass = code.path.startsWith('src/bcv2/') ? ' class="bcv2-figure"' : ' class="inline-figure"';
      return `<figure${figureClass}>\n  <video autoplay muted loop playsinline${poster ? ` poster="${poster.src}"` : ''} width="${sources[0].width}" height="${sources[0].height}" aria-label="Describe the video">\n    ${sources.map((source) => `<source src="${source.src}" type="${source.type}">`).join('\n    ')}\n  </video>\n  <figcaption>Caption</figcaption>\n</figure>`;
    }
    const largest = images[images.length - 1];
    const portrait = largest.height > largest.width;
    const figureClass = code.path.startsWith('src/bcv2/') ? ` class="bcv2-figure${portrait ? ' bcv2-figure-tall' : ''}"` : '';
    const sizes = portrait ? '(max-width: 460px) calc(100vw - 40px), 420px' : '(max-width: 860px) calc(100vw - 40px), 820px';
    const srcset = images.map((image) => `${image.src} ${image.width}w`).join(', ');
    return `<figure${figureClass}>\n  <img src="${images[0].src}" srcset="${srcset}" sizes="${sizes}" width="${largest.width}" height="${largest.height}" alt="Describe the photo" loading="lazy" decoding="async">\n  <figcaption>Caption</figcaption>\n</figure>`;
  }

  // Keep each preview's scroll and open sections across the reload after a save.
  function rememberFrameViews() {
    pendingView = {};
    canvas.querySelectorAll('[data-frame]').forEach((frame) => {
      const document = frame.contentDocument;
      if (!document) return;
      const open = Array.from(document.querySelectorAll('details')).map((details, index) => (details.open ? index : -1)).filter((index) => index >= 0);
      pendingView[frame.dataset.frame] = { scroll: frame.contentWindow.scrollY, open };
    });
  }

  function restoreFrameView(frame) {
    const view = pendingView?.[frame.dataset.frame];
    if (!view) return;
    delete pendingView[frame.dataset.frame];
    const details = frame.contentDocument.querySelectorAll('details');
    view.open.forEach((index) => { if (details[index]) details[index].open = true; });
    requestAnimationFrame(() => frame.contentWindow.scrollTo(0, view.scroll));
  }

  // Ctrl+S (Cmd+S) saves from anywhere in Studio and in every preview, never the browser's
  // own Save page: the code panel's file when you're in it or it's the only thing unsaved,
  // otherwise the page.
  function saveShortcut(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's') return false;
    if (event.defaultPrevented) return true;
    event.preventDefault();
    const codeUnsaved = Boolean(code.path && !code.readOnly && code.dirty);
    const pageUnsaved = dirty || wysiwyg.isDirty();
    const inCode = Boolean(event.target?.closest?.('[data-code-panel]'));
    if (codeUnsaved && (inCode || !pageUnsaved)) saveCode();
    else if (pageUnsaved) save();
    else showToast('Nothing unsaved.');
    return true;
  }

  async function saveCode() {
    if (!code.path || code.readOnly || !code.dirty) return;
    codeSave.disabled = true;
    setState('Saving and rebuilding…', 'busy');
    try {
      const result = await api('/api/source/write', { method: 'POST', body: JSON.stringify({ path: code.path, content: codeText.value, hash: code.hash }) });
      code.hash = result.hash;
      code.dirty = false;
      // The page's template may have changed under its undo steps.
      wysiwyg.clearHistory();
      branchElement.textContent = `${result.status.branch || 'Git'} · ${result.status.changes} changed file${result.status.changes === 1 ? '' : 's'}`;
      if (result.buildError) {
        updateRevert();
        setState('Build failed', 'bad');
        codeHint.innerHTML = `<div>Saved, but the site didn't build. Fix the code and save again.</div><pre class="code-error">${escapeHtml(result.buildError.slice(-1800))}</pre>`;
        showToast('Saved, but the build failed. The error is in the code panel.');
        return;
      }
      setDirty(dirty);
      showToast('Saved. The previews now show the new version.');
      rememberFrameViews();
      renderFrames();
      refreshChangeCount();
    } catch (error) {
      codeSave.disabled = false;
      setState('Save failed', 'bad');
      showToast(error.message);
    }
  }

  inspectButton.addEventListener('click', () => setInspect(!inspecting));
  codeButton.addEventListener('click', () => {
    if (!codePanel.hidden) { showCodePanel(false); return; }
    showCodePanel(true);
    if (!code.path && selected?.source) openSource(selected.source).catch((error) => showToast(error.message));
    else if (!code.path) codeFind.focus();
  });
  document.querySelector('[data-code-close]').addEventListener('click', () => showCodePanel(false));
  codeSave.addEventListener('click', saveCode);
  codeText.addEventListener('input', markCodeDirty);
  codeText.addEventListener('scroll', () => { codeGutter.scrollTop = codeText.scrollTop; });
  codeText.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveCode(); return; }
    if (event.key === 'Tab' && !event.shiftKey && !codeText.readOnly) {
      event.preventDefault();
      if (!document.execCommand('insertText', false, '  ')) codeText.setRangeText('  ', codeText.selectionStart, codeText.selectionEnd, 'end');
      markCodeDirty();
    }
  });
  codeInsert.addEventListener('change', () => {
    const snippet = snippets[Number(codeInsert.value)];
    codeInsert.value = '';
    if (snippet) insertCode(snippet.text);
  });
  codeFind.addEventListener('keydown', async (event) => {
    if (event.key === 'Escape') { codeResults.hidden = true; return; }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    try {
      const page = canvas.querySelector('[data-frame]')?.contentWindow?.location.pathname || selected?.url;
      findResults = (await api('/api/source/find', { method: 'POST', body: JSON.stringify({ query: codeFind.value, page }) })).results;
      codeResults.hidden = false;
      codeResults.innerHTML = findResults.length
        ? findResults.map((hit, index) => `<button type="button" data-result="${index}"><b>${escapeHtml(hit.path.replace(/^src\//, ''))}:${hit.line}</b> ${escapeHtml(hit.text)}</button>`).join('')
        : '<div class="code-hint">No matches.</div>';
    } catch (error) { showToast(error.message); }
  });
  codeFind.addEventListener('search', () => { if (!codeFind.value) codeResults.hidden = true; });
  codeResults.addEventListener('click', (event) => {
    const hit = findResults[Number(event.target.closest('[data-result]')?.dataset.result)];
    if (hit) openSource(hit.path, hit).catch((error) => showToast(error.message));
  });
  codeHint.addEventListener('click', (event) => {
    const [kind, index] = (event.target.closest('[data-jump]')?.dataset.jump || '').split('-');
    const target = hintTargets[kind]?.[Number(index)];
    if (target) openSource(target.path, target, true).catch((error) => showToast(error.message));
  });
  codePhotoButton.addEventListener('click', () => {
    if (!code.path || code.readOnly) { showToast('Open the page\'s code first, then put the cursor where the photo goes.'); return; }
    codePhotoFile.click();
  });
  codePhotoFile.addEventListener('change', async () => {
    const file = codePhotoFile.files[0];
    codePhotoFile.value = '';
    if (!file) return;
    const cursor = codeText.selectionStart;
    try {
      setState('Resizing the photo…', 'busy');
      const { images } = await api('/api/source/photo', { method: 'POST', body: JSON.stringify({ name: file.name, data: await fileData(file), forPath: code.path }) });
      setDirty(dirty);
      codeText.focus();
      codeText.setSelectionRange(cursor, cursor);
      insertCode(photoSnippet(images));
      showToast(images.some((image) => image.type?.startsWith('video/'))
        ? `Made a ${images[0].width} px video (${fileSize(images[0].size)}). Describe it in aria-label, then save.`
        : `Made ${images.map((image) => `${image.width} px (${Math.round(image.size / 1024)} KB)`).join(' and ')}. Describe the photo in alt, then save.`);
    } catch (error) {
      setState('Photo failed', 'bad');
      showToast(error.message);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (saveShortcut(event)) return;
    if (undoShortcut(event)) return;
    if (event.key === 'Escape' && focusMode && !event.target.closest('dialog')) { setFocus(false); return; }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key.toLowerCase() === 'i') setInspect(!inspecting);
    else if (event.key.toLowerCase() === 'f') setFocus(!focusMode);
  });

  // ---- Focus mode: one large preview, the page list hidden, and every control in one
  // compact ribbon (hover a button for what it does). Esc or F leaves it.
  const focusHomes = [];
  let enteredFullscreen = false;

  let focusSize = desktopRatio;
  let ribbonPinned = true;
  try {
    if (['16:10', '16:9', 'full'].includes(localStorage.getItem('studio-focus-size'))) focusSize = localStorage.getItem('studio-focus-size');
    ribbonPinned = localStorage.getItem('studio-ribbon-pinned') !== '0';
  } catch {}
  const focusSizeField = document.querySelector('[data-focus-size]');
  const focusSizeButtons = Array.from(document.querySelectorAll('[data-size]'));
  const pinButton = document.querySelector('[data-pin]');

  function refitFrames() {
    canvas.querySelectorAll('[data-frame]').forEach((frame) => fitFrame(frame));
  }

  function updateFocusControls() {
    const desktopShown = visibleViews().some((key) => !viewDefinitions[key].phone);
    focusSizeButtons.forEach((button) => {
      button.classList.toggle('active', button.dataset.size === focusSize);
      button.disabled = !desktopShown;
    });
    document.body.classList.toggle('unpinned', focusMode && !ribbonPinned);
    pinButton.setAttribute('aria-pressed', String(ribbonPinned));
    pinButton.title = ribbonPinned
      ? 'Toolbar pinned. Click to hide it until you move the mouse to the top of the screen.'
      : 'Toolbar hidden until you move the mouse to the top of the screen. Click to keep it showing.';
  }

  function setFocus(next) {
    if (next === focusMode) return;
    focusMode = next;
    document.body.classList.toggle('focus', focusMode);
    focusSizeField.hidden = !focusMode;
    pinButton.hidden = !focusMode;
    updateFocusControls();
    if (focusMode) {
      [picker, stateElement, topActions].forEach((element) => focusHomes.push([element, element.parentNode, element.nextSibling]));
      viewbar.prepend(picker, stateElement, topActions);
      enteredFullscreen = false;
      document.documentElement.requestFullscreen?.().then(() => { enteredFullscreen = true; }).catch(() => {});
    } else {
      focusHomes.reverse().forEach(([element, parent, nextSibling]) => parent.insertBefore(element, nextSibling));
      focusHomes.length = 0;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    focusButton.textContent = focusMode ? 'Exit focus' : 'Focus';
    focusButton.setAttribute('aria-pressed', String(focusMode));
    rememberFrameViews();
    renderFrames();
  }

  focusButton.addEventListener('click', () => setFocus(!focusMode));
  document.querySelectorAll('.view-options input').forEach((input) => input.addEventListener('change', updateFocusControls));
  focusSizeButtons.forEach((button) => button.addEventListener('click', () => {
    focusSize = button.dataset.size;
    try { localStorage.setItem('studio-focus-size', focusSize); } catch {}
    updateFocusControls();
    refitFrames();
  }));
  pinButton.addEventListener('click', () => {
    ribbonPinned = !ribbonPinned;
    try { localStorage.setItem('studio-ribbon-pinned', ribbonPinned ? '1' : '0'); } catch {}
    updateFocusControls();
    pinButton.blur();
  });
  window.addEventListener('resize', () => { refitFrames(); placePhotoPop(); });
  document.addEventListener('fullscreenchange', () => {
    // Esc in full screen leaves the browser's full screen; leave focus mode with it.
    if (!document.fullscreenElement && focusMode && enteredFullscreen) setFocus(false);
    else refitFrames();
  });

  // The Markdown cheat sheet under the toolbar.
  const markdownHelp = document.querySelector('[data-md-panel]');
  document.querySelector('[data-md-help]').addEventListener('click', () => { markdownHelp.hidden = !markdownHelp.hidden; });
  document.addEventListener('mousedown', (event) => {
    if (!markdownHelp.hidden && !event.target.closest('[data-md-panel], [data-md-help]')) markdownHelp.hidden = true;
  });
  window.addEventListener('beforeunload', (event) => {
    const kept = dirty && writeDraft();
    if (!code.dirty && (!dirty || kept)) return;
    event.preventDefault();
    event.returnValue = '';
  });

  search.addEventListener('input', () => renderLibrary(search.value));
  picker.addEventListener('change', () => selectItem(items.find((item) => item.id === picker.value)));
  editButton.addEventListener('click', toggleEditing);
  saveButton.addEventListener('click', save);
  document.querySelectorAll('.view-options input').forEach((input) => input.addEventListener('change', renderFrames));
  desktopRatioButtons.forEach((button) => button.addEventListener('click', () => setDesktopRatio(button.dataset.desktopRatio)));
  defaultOpenButtons.forEach((button) => button.addEventListener('click', () => {
    const modeChanged = previewMode !== 'shared';
    previewMode = 'shared';
    defaultExpanded = button.dataset.defaultOpen === 'true';
    setDirty(true);
    updateVariantControls();
    if (modeChanged) renderFrames();
    else applyVariantsToFrames(false);
  }));
  async function handleCropControlClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.showMode) { showMode(button.dataset.showMode); return; }
    const mode = button.dataset.mode;
    const device = button.dataset.device;
    if (button.hasAttribute('data-crop-expand')) { openCropDialog(mode, device); return; }
    if (button.hasAttribute('data-crop-reset')) { resetCrop(mode, device); return; }
    if (button.dataset.variantField) {
      if (button.dataset.variantField === 'cropFill' && button.dataset.value === 'match') {
        const sampled = await sampleEdgeColor(leadImage());
        if (sampled) variantFor(mode, device, true).cropColor = sampled;
      }
      changeVariant(mode, device, button.dataset.variantField, button.dataset.value, mode === 'shared' && button.dataset.variantField !== 'titlePlacement');
      return;
    }
    if (button.dataset.zoomStep) {
      const modeChanged = previewMode !== mode;
      previewMode = mode;
      const variant = variantFor(mode, device, true);
      variant.cropZoom = snapZoom(clamp(variant.cropZoom + Number(button.dataset.zoomStep), .5, 3));
      setDirty(true);
      updateVariantControls();
      if (modeChanged) renderFrames();
      else applyVariantsToFrames(true);
      return;
    }
    if (button.hasAttribute('data-eyedropper')) {
      try {
        if (!window.EyeDropper) {
          button.closest('.crop-options')?.querySelector('[data-crop-color]')?.click();
          return;
        }
        const result = await new window.EyeDropper().open();
        const variant = variantFor(mode, device, true);
        variant.cropColor = result.sRGBHex;
        variant.cropFill = 'match';
        previewMode = mode;
        setDirty(true);
        updateVariantControls();
        applyVariantsToFrames(true);
      } catch (error) {
        if (error?.name !== 'AbortError') showToast('Could not sample that color.');
      }
    }
  }

  function handleCropControlInput(event) {
    const control = event.target;
    const mode = control.dataset.mode;
    const device = control.dataset.device;
    if (control.matches('[data-crop-zoom]')) {
      const modeChanged = previewMode !== mode;
      previewMode = mode;
      variantFor(mode, device, true).cropZoom = snapZoom(clamp(Number(control.value), .5, 3), .025);
      setDirty(true);
      if (modeChanged) { renderSurfaceMatrix(); renderFrames(); }
      else updateCropPreview(mode, device);
    }
    if (control.matches('[data-crop-color]')) {
      const modeChanged = previewMode !== mode;
      previewMode = mode;
      const variant = variantFor(mode, device, true);
      variant.cropColor = control.value;
      variant.cropFill = 'match';
      setDirty(true);
      if (modeChanged) { renderSurfaceMatrix(); renderFrames(); }
      else updateCropPreview(mode, device);
    }
  }

  surfaceMatrix.addEventListener('click', handleCropControlClick);
  surfaceMatrix.addEventListener('input', handleCropControlInput);
  cropDialog.addEventListener('click', handleCropControlClick);
  cropDialog.addEventListener('input', handleCropControlInput);
  cropDialog.addEventListener('close', () => { cropDialogSurface = null; });
  // A click anywhere in Studio ends the step being typed, so what comes next undoes on its own.
  document.addEventListener('pointerdown', () => wysiwyg.checkpoint(), true);
  document.querySelectorAll('[data-undo], [data-redo]').forEach((button) => {
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => (button.matches('[data-undo]') ? wysiwyg.undo() : wysiwyg.redo()));
  });
  showHistory({ undo: 0, redo: 0 });
  document.querySelectorAll('[data-command]').forEach((button) => button.addEventListener('mousedown', (event) => { event.preventDefault(); runCommand(button.dataset.command); }));
  document.querySelectorAll('[data-block]').forEach((button) => button.addEventListener('mousedown', (event) => { event.preventDefault(); runCommand('formatBlock', button.dataset.block); }));
  document.querySelector('[data-link]').addEventListener('mousedown', (event) => {
    event.preventDefault();
    const url = window.prompt('Link URL');
    if (url) runCommand('createLink', url);
  });
  document.querySelector('[data-inline-image]').addEventListener('click', () => {
    if (lastEditTarget === 'page' && wysiwyg.hasSelection()) { pagePhotoFile.dataset.row = ''; pagePhotoFile.click(); return; }
    if (!activeRange) { showToast('Place the cursor in the page text first.'); return; }
    inlineFile.click();
  });

  // ---- On-page editor: extra toolbar buttons, the block menu and the context bar ----
  const pagePhotoFile = document.querySelector('[data-page-photo-file]');
  const replacePhotoFile = document.querySelector('[data-replace-photo-file]');
  const blockSnippets = {
    paragraph: '<p>New paragraph</p>',
    title: '<h1>Title</h1>',
    heading: '<h2>Heading</h2>',
    subheading: '<h3>Subheading</h3>',
    list: '<ul><li>First item</li><li>Second item</li></ul>',
    note: '<section class="update-card"><h2>Title</h2><p>Text</p></section>',
    section: '<details class="bcv2-section" id="new-section"><summary><span class="bcv2-section-title">Section title</span></summary><p>Text</p></details>',
    divider: '<hr>',
    columns: '<div class="columns"><div class="column"><p>Left column</p></div><div class="column"><p>Right column</p></div></div>'
  };

  // Boxes: outlines and names every box on the page, so the layout shows.
  const boxesButton = document.querySelector('[data-boxes]');
  let boxesOn = false;
  try { boxesOn = localStorage.getItem('studio-boxes') === '1'; } catch {}
  boxesButton.setAttribute('aria-pressed', String(boxesOn));
  wysiwyg.setXray(boxesOn);
  boxesButton.addEventListener('mousedown', (event) => event.preventDefault());
  boxesButton.addEventListener('click', () => {
    boxesOn = !boxesOn;
    boxesButton.setAttribute('aria-pressed', String(boxesOn));
    try { localStorage.setItem('studio-boxes', boxesOn ? '1' : '0'); } catch {}
    wysiwyg.setXray(boxesOn);
  });
  document.querySelector('[data-key-chip]').addEventListener('mousedown', (event) => {
    event.preventDefault();
    const info = wysiwyg.current();
    if (!info.region?.dataset.studioRegion?.startsWith('src/bcv2/index.njk')) { showToast('Button names work on the BCv2 guide.'); return; }
    const label = window.prompt('Button name, as printed on the card', 'MODE');
    if (label) wysiwyg.insertInline(wysiwyg.keyChip(label.trim().toUpperCase()));
  });
  document.querySelector('[data-add-block]').addEventListener('change', (event) => {
    const choice = event.target.value;
    event.target.value = '';
    if (choice === 'photo' || choice === 'photoRow' || choice === 'photoText') {
      if (!wysiwyg.current().region) { showToast('Click where the photo goes on the page first.'); return; }
      pagePhotoFile.dataset.row = { photo: '', photoRow: '1', photoText: 'text' }[choice];
      pagePhotoFile.click();
      return;
    }
    if (blockSnippets[choice]) wysiwyg.insertBlock(blockSnippets[choice]);
  });
  pagePhotoFile.addEventListener('change', async () => {
    const files = Array.from(pagePhotoFile.files);
    pagePhotoFile.value = '';
    if (!files.length) return;
    const mode = pagePhotoFile.dataset.row;
    try { await wysiwyg.insertPhotos(mode === 'text' ? [files[0]] : files, mode === 'text' ? 'text' : mode === '1'); } catch (error) { setState('Photo failed', 'bad'); showToast(error.message); }
  });
  replacePhotoFile.addEventListener('change', async () => {
    const file = replacePhotoFile.files[0];
    replacePhotoFile.value = '';
    if (!file) return;
    try { await wysiwyg.replacePhoto(file); } catch (error) { setState('Photo failed', 'bad'); showToast(error.message); }
  });
  contextBar.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) event.preventDefault();
  });
  contextBar.addEventListener('click', (event) => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act.startsWith('op-')) {
      const type = act.slice(3);
      if (type === 'remove' && !window.confirm('Delete this whole block from the page?')) return;
      wysiwyg.blockAction(type);
    } else if (act === 'replacePhoto') {
      replacePhotoFile.click();
    } else if (act === 'chipText') {
      const chip = wysiwyg.current().target;
      const value = window.prompt('Text (saved in its data file)', chip?.textContent.trim() || '');
      if (value !== null) wysiwyg.act('chipText', value.trim());
    } else {
      wysiwyg.act(act);
    }
  });
  contextBar.addEventListener('mouseover', (event) => {
    const crumb = event.target.closest('[data-crumb]');
    wysiwyg.hoverPath(crumb ? Number(crumb.dataset.crumb) : null);
  });
  contextBar.addEventListener('mouseleave', () => wysiwyg.hoverPath(null));
  contextBar.addEventListener('input', (event) => {
    const field = event.target.closest('[data-context-input]');
    if (!field) return;
    wysiwyg.act(field.dataset.contextInput, field.value);
    if (field.dataset.contextInput === 'photoWidth') showPhotoWidth(Number(field.value));
  });
  inlineFile.addEventListener('change', async () => {
    const file = inlineFile.files[0];
    inlineFile.value = '';
    if (!file) return;
    try {
      const imagePath = await upload(file);
      runCommand('insertHTML', `<figure class="inline-figure"><img src="${escapeHtml(imagePath)}" alt="" loading="lazy"><figcaption>Describe this image</figcaption></figure><p><br></p>`);
    } catch (error) { setState('Upload failed', 'bad'); showToast(error.message); }
  });
  document.querySelector('[data-details]').addEventListener('click', () => {
    if (selected.type !== 'post') { showToast('This page has no post details.'); return; }
    detailsDialog.showModal();
  });
  Object.values(detailFields).forEach((field) => field.addEventListener('input', () => setDirty(true)));
  document.querySelector('[data-upload-lead]').addEventListener('click', () => leadFile.click());
  leadFile.addEventListener('change', async () => {
    const file = leadFile.files[0];
    leadFile.value = '';
    if (!file) return;
    try {
      const imagePath = await upload(file);
      detailFields.image.value = imagePath;
      renderSurfaceMatrix();
      canvas.querySelectorAll('[data-frame]').forEach((frame) => {
        const image = frame.contentDocument?.querySelector('.post-gallery img, .post-hero img');
        if (image) image.src = imagePath;
      });
      setDirty(true);
    } catch (error) { setState('Upload failed', 'bad'); showToast(error.message); }
  });

  document.addEventListener('keydown', (event) => {
    if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || selected?.type !== 'post') return;
    if (event.target.closest('input, select, [contenteditable="true"]')) return;
    event.preventDefault();
    moveItem(selected.id, event.key === 'ArrowUp' ? 'up' : 'down');
  });

  // ---- Sync and Changes ----
  // Studio saves on this PC only. Claude reviews and publishes; Sync brings this folder up to the live site.

  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const stateWords = { '??': 'new', M: 'changed', A: 'added', D: 'deleted', R: 'renamed' };

  let lastChanges = null;
  const siteFiles = (result) => result.files.filter((file) => file.path.startsWith('src/'));
  const fileLine = (file) => `  ${(stateWords[file.state] || stateWords[file.state[0]] || file.state).padEnd(8)} ${file.path}`;

  function describeChanges(result) {
    const lines = [];
    const site = siteFiles(result);
    const other = result.files.filter((file) => !file.path.startsWith('src/'));
    if (result.fetchError) lines.push(result.fetchError, '');
    if (result.behind) lines.push(`The live site has ${plural(result.behind, 'newer update')}. Publish brings ${result.behind === 1 ? 'it' : 'them'} in first; Sync does too.`, '');
    if (site.length) lines.push(`${plural(site.length, 'saved file')} not live yet:`, ...site.map(fileLine));
    if (result.ahead) lines.push('', `${plural(result.ahead, 'commit')} made here, not pushed yet. Publish pushes ${result.ahead === 1 ? 'it' : 'them'}.`);
    if (!site.length && !result.ahead && !result.behind) lines.push('Nothing to publish. Studio matches the live site.');
    if (other.length) lines.push('', 'Changed outside src/ (Studio never publishes or resets these):', ...other.map(fileLine));
    return lines.join('\n');
  }

  function showChangeCount(result) {
    lastChanges = result;
    const pending = siteFiles(result).length + result.ahead;
    publishOpenButton.textContent = pending ? `Publish · ${pending}` : 'Publish';
  }

  function renderPublish(result, heading = '') {
    showChangeCount(result);
    changesLog.textContent = `${heading ? `${heading}\n\n` : ''}${describeChanges(result)}`;
    const unsaved = dirty || code.dirty;
    publishNow.disabled = unsaved || !(siteFiles(result).length || result.ahead);
    publishNote.textContent = unsaved ? 'Save or revert your unsaved changes first.' : '';
    const last = result.lastCommit;
    lastPublish.textContent = last ? `Last on the site: "${last.subject}", ${new Date(last.date).toLocaleString()}` : '';
    undoRow.hidden = !(last?.subject?.startsWith('Studio: ') && !result.ahead && !result.behind && !siteFiles(result).length);
  }

  function afterGitChange() {
    clearDraft();
    editing = false;
    draftContent = null;
    legacyBase = null;
    formatbar.hidden = true;
    contextBar.hidden = true;
    wysiwyg.clearHistory();
    wysiwyg.reset();
    return refreshSite(false).then(async () => {
      const current = items.find((item) => item.id === selected?.id);
      if (current) selected = current;
      editButton.textContent = 'Edit';
      renderLibrary(search.value);
      await reloadOpenFile();
      setDirty(false);
      rememberFrameViews();
      renderFrames();
    });
  }

  async function refreshChangeCount(fetchFirst = false) {
    try {
      const result = await api('/api/changes', { method: 'POST', body: JSON.stringify({ fetch: fetchFirst }) });
      showChangeCount(result);
      return result;
    } catch (_) { return null; }
  }

  async function openPublish() {
    changesLog.textContent = 'Checking the live site…';
    publishNow.disabled = true;
    undoRow.hidden = true;
    publishNote.textContent = '';
    if (!publishDialog.open) publishDialog.showModal();
    try {
      renderPublish(await api('/api/changes', { method: 'POST', body: JSON.stringify({ fetch: true }) }));
    } catch (error) { changesLog.textContent = error.message; }
  }

  async function publishSaved() {
    publishNow.disabled = true;
    undoRow.hidden = true;
    changesLog.textContent = 'Building, committing and pushing to GitHub…';
    setState('Publishing…', 'busy');
    try {
      const result = await api('/api/publish', { method: 'POST', body: '{}' });
      renderPublish(result, `Published: ${result.published}\nThe live site updates in about a minute.`);
      setState('Published', 'good');
      showToast('Published. The live site updates in about a minute.');
      branchElement.textContent = `${result.branch} · ${result.files.length} changed file${result.files.length === 1 ? '' : 's'}`;
    } catch (error) {
      changesLog.textContent = error.message;
      setState('Publish failed', 'bad');
      publishNow.disabled = false;
    }
  }

  async function undoLastPublish() {
    const subject = lastChanges?.lastCommit?.subject || 'the last publish';
    if (!window.confirm(`Undo "${subject}" on the live site? Studio publishes a new commit that reverses it.`)) return;
    undoRow.hidden = true;
    publishNow.disabled = true;
    changesLog.textContent = 'Undoing and pushing to GitHub…';
    setState('Undoing the last publish…', 'busy');
    try {
      const result = await api('/api/undo-publish', { method: 'POST', body: '{}' });
      await afterGitChange();
      renderPublish(result, `Undone: ${result.undone}\nThe live site updates in about a minute.`);
      setState('Undone', 'good');
      showToast('Undone. The live site updates in about a minute.');
    } catch (error) {
      changesLog.textContent = error.message;
      setState('Undo failed', 'bad');
    }
  }

  async function revertUnsaved() {
    if (!(dirty || code.dirty || readDraft())) return;
    if (!window.confirm('Throw away your unsaved changes and go back to the last saved version?')) return;
    if (code.dirty) await reloadOpenFile();
    clearDraft();
    if (dirty) {
      wysiwyg.dropUnsaved();
      wysiwyg.reset();
      draftContent = null;
      legacyBase = null;
      variantSettings = JSON.parse(JSON.stringify(selected.presentation?.variants || {}));
      defaultExpanded = Boolean(selected.presentation?.defaultExpanded);
      setDirty(false);
      populateDetails();
      rememberFrameViews();
      renderFrames();
    }
    setDirty(false);
    showToast('Back to the last saved version.');
  }

  async function reloadOpenFile() {
    if (!code.path) return;
    const top = codeText.scrollTop;
    const cursor = codeText.selectionStart;
    try {
      const result = await api('/api/source/read', { method: 'POST', body: JSON.stringify({ path: code.path }) });
      code = { path: result.path, hash: result.hash, readOnly: result.readOnly, dirty: false };
      codeText.value = result.content;
      codeSave.disabled = true;
      gutterLines = 0;
      codeText.setSelectionRange(cursor, cursor);
      codeText.scrollTop = top;
      renderGutter();
    } catch (_) {
      code = { path: '', hash: '', readOnly: false, dirty: false };
      codeText.value = '';
      codePath.textContent = 'No file open';
      renderGutter();
    }
    updateRevert();
  }

  // Sync: make Studio match the live site. Saved edits in src/ that aren't published are put back.
  async function sync() {
    syncButton.disabled = true;
    try {
      setState('Checking the live site…', 'busy');
      const state = await api('/api/changes', { method: 'POST', body: JSON.stringify({ fetch: true }) });
      const site = siteFiles(state);
      const unsaved = dirty || code.dirty;
      const warning = [
        site.length ? `Sync puts ${plural(site.length, 'saved file')} back to the live version:\n\n${site.map((file) => file.path).join('\n')}` : '',
        unsaved ? 'Your unsaved changes will be lost too.' : ''
      ].filter(Boolean).join('\n\n');
      if (warning && !window.confirm(`${warning}\n\nSync anyway?`)) { setDirty(dirty); return; }
      setState('Syncing with the live site…', 'busy');
      const result = await api('/api/sync', { method: 'POST', body: JSON.stringify({ discard: true }) });
      await afterGitChange();
      showChangeCount(result);
      showToast([
        site.length ? `Put back ${plural(site.length, 'file')}.` : '',
        result.pulled ? `Got ${plural(result.pulled, 'update')} from the live site.` : 'Studio matches the live site.'
      ].filter(Boolean).join(' '));
    } catch (error) {
      setState('Sync failed', 'bad');
      showToast(error.message.split('\n')[0]);
      changesLog.textContent = error.message;
      publishNow.disabled = true;
      if (!publishDialog.open) publishDialog.showModal();
    } finally { syncButton.disabled = false; }
  }

  syncButton.addEventListener('click', sync);
  revertButton.addEventListener('click', revertUnsaved);
  publishOpenButton.addEventListener('click', openPublish);
  publishNow.addEventListener('click', publishSaved);
  document.querySelector('[data-undo-publish]').addEventListener('click', undoLastPublish);

  setDesktopRatio(desktopRatio, false);
  applyShellSplits();
  canvasObserver.observe(canvas);
  refreshSite().then(async () => {
    const result = await refreshChangeCount(true);
    if (result?.behind) showToast(`The live site has ${plural(result.behind, 'newer update')}. Publish or Sync brings ${result.behind === 1 ? 'it' : 'them'} in.`);
  }).catch((error) => {
    setState('Studio could not load', 'bad');
    canvas.innerHTML = `<p class="empty">${escapeHtml(error.message)}</p>`;
  });
}());
