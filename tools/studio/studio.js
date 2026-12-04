(function () {
  const config = window.__STUDIO__ || {};

  const canvas = document.querySelector('[data-canvas]');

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
  // The page menu at the top (it moves into the ribbon in focus mode).
  const picker = document.querySelector('[data-picker]');
  const menuButton = document.querySelector('[data-menu-button]');
  const menuPanel = document.querySelector('[data-menu-panel]');
  const menuSearch = document.querySelector('[data-menu-search]');
  const menuList = document.querySelector('[data-menu-list]');
  const coverButton = document.querySelector('[data-cover]');
  const coverPanel = document.querySelector('[data-cover-panel]');
  const coverBody = document.querySelector('[data-cover-body]');
  const coverTitle = coverButton.title;
  let lastPanelScroll = 0;
  const homePanel = document.querySelector('[data-home-panel]');
  const homeBody = document.querySelector('[data-home-body]');
  const coverSave = document.querySelector('[data-cover-save]');
  const coverStatus = document.querySelector('[data-cover-state]');
  const coverFile = document.querySelector('[data-cover-file]');
  const cropDialog = document.querySelector('[data-crop-dialog]');
  const publishDialog = document.querySelector('[data-publish-dialog]');
  const backupsDialog = document.querySelector('[data-backups-dialog]');
  const backupsList = document.querySelector('[data-backups-list]');
  const changesLog = document.querySelector('[data-changes-log]');
  const publishNow = document.querySelector('[data-publish-now]');
  const publishNote = document.querySelector('[data-publish-note]');
  const undoRow = document.querySelector('[data-undo-row]');
  const lastPublish = document.querySelector('[data-last-publish]');
  const toast = document.querySelector('[data-toast]');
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
  let toastTimer = null;
  // A save is running (save()).
  let saving = false;
  // What the previews show for an article or project: its page, or its tile on its list.
  let previewMode = 'page';
  // The Cover panel's working copy of the selected post's settings, and whether it's unsaved.
  let cover = null;
  let coverDirty = false;
  let cropDialogSurface = null;
  let lastContext = null;
  let focusMode = false;

  const contextBar = document.querySelector('[data-context]');
  const counter = document.querySelector('[data-counter]');
  const focusButton = document.querySelector('[data-focus]');
  const topActions = document.querySelector('.top-actions');
  const viewbar = document.querySelector('.viewbar');

  // The on-page editor (wysiwyg.js): writes edits straight into templates and data files.
  const wysiwyg = window.createStudioWysiwyg({
    api: (path, options) => api(path, options),
    toast: (message, options) => showToast(message, options),
    setState: (message, tone) => setState(message, tone),
    frames: () => Array.from(canvas.querySelectorAll('[data-frame]')),
    markDirty: () => setDirty(true),
    // Undo went back to the saved version of the page.
    markClean: () => { clearDraft(); setDirty(false); },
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
      showToast(error.message, { stay: true });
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
  // except in a text box or the code panel, which keep their own. While the Cover panel is open
  // they undo and redo its changes instead.
  function undoShortcut(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return false;
    if (event.target.closest?.('textarea, select, [contenteditable="true"], [data-code-panel], input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="color"])')) return false;
    const redo = key === 'y' || event.shiftKey;
    if (!coverPanel.hidden && cover) {
      event.preventDefault();
      stepCover(redo ? 1 : -1);
      return true;
    }
    if (!editing || event.target.closest?.('dialog')) return false;
    event.preventDefault();
    if (redo) wysiwyg.redo(); else wysiwyg.undo();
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

  // A message shows for 4 s plus 50 ms a character (at most 15 s), and stays while the pointer
  // is over it. One that says something wasn't done (`stay`) stays until its × is clicked.
  function showToast(message, { stay = false } = {}) {
    clearTimeout(toastTimer);
    toast.replaceChildren(document.createTextNode(message));
    toast.classList.toggle('stay', stay);
    if (stay) {
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'toast-close';
      close.textContent = '×';
      close.title = 'Close';
      close.setAttribute('aria-label', 'Close the message');
      close.addEventListener('click', () => { clearTimeout(toastTimer); toast.classList.remove('show'); });
      toast.append(close);
    }
    toast.classList.add('show');
    if (!stay) toastTimer = setTimeout(hideToast, Math.min(15000, 4000 + message.length * 50));
  }

  function hideToast() {
    if (toast.matches(':hover')) { toastTimer = setTimeout(hideToast, 1200); return; }
    toast.classList.remove('show');
  }

  function setState(message, tone = '') {
    stateElement.dataset.tone = tone;
    stateElement.title = message;
    stateElement.querySelector('span').textContent = message;
  }

  // `dirty`: anything unsaved, on the page (tracked by the on-page editor) or in the Cover panel.
  function setDirty(next = true) {
    dirty = Boolean(next) || coverDirty;
    saveButton.disabled = !dirty || saving;
    coverSave.disabled = !dirty || saving;
    coverStatus.textContent = coverDirty ? 'Unsaved changes' : '';
    updateRevert();
    // While a save runs, the state says so; typing goes on and is kept.
    if (saving) { if (dirty && editing) scheduleDraft(); return; }
    if (dirty) setState(wysiwyg.isDirty() ? 'Unsaved changes · draft kept' : 'Unsaved changes', 'busy');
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
    if (!selected || !editing || !wysiwyg.isDirty()) return false;
    const page = wysiwyg.draft();
    if (!page) return false;
    try {
      localStorage.setItem(draftKey(), JSON.stringify({ saved: Date.now(), page }));
      return true;
    } catch { return false; }
  }

  // ---- The page menu: every page Studio edits, grouped, with drafts marked ----
  const listOf = (item) => item?.lists?.[0] || null;
  // The tile preview shows the post's first list, or the Projects page while its subtiles are
  // being changed (they show only there).
  let tileList = null;
  const tileListOf = (item) => (tileList && item?.lists?.includes(tileList) ? tileList : listOf(item));
  const listUrl = (list) => (list === 'projects' ? '/projects/' : '/articles/');

  function menuGroups() {
    const posts = items.filter((item) => item.type === 'post');
    const pages = items.filter((item) => item.type !== 'post');
    const shown = new Set();
    const take = (list) => list.filter((item) => !shown.has(item.id) && shown.add(item.id));
    const onList = (list) => (site?.order?.[list] || []).map((slug) => posts.find((item) => item.id === slug)).filter(Boolean);
    // A post on both lists shows under both.
    const articles = take(onList('articles'));
    const projects = onList('projects');
    projects.forEach((item) => shown.add(item.id));
    const hardware = projects.filter((item) => item.kind !== 'Open source');
    const openSource = projects.filter((item) => item.kind === 'Open source');
    return [
      { label: 'Site', items: pages.filter((item) => item.group !== 'bcv2') },
      { label: 'Articles', items: articles },
      { label: 'Projects', items: hardware, subgroups: [
        { label: 'Open source', items: openSource },
        { label: 'The Negotiator II', items: pages.filter((item) => item.group === 'bcv2') },
        { label: 'Subtiles', items: take(posts.filter((item) => item.link)) }
      ] },
      { label: 'Not on a list', items: take(posts) }
    ];
  }

  function renderMenu() {
    const query = menuSearch.value.trim().toLowerCase();
    const matches = (item) => !query || item.title.toLowerCase().includes(query);
    const row = (item, sub) => `<button type="button" class="menu-item${sub ? ' sub' : ''}${selected?.id === item.id ? ' active' : ''}" data-item="${escapeHtml(item.id)}">${escapeHtml(item.title)}${item.draft ? '<small>Draft</small>' : ''}</button>`;
    menuList.innerHTML = menuGroups().map((group) => {
      const own = group.items.filter(matches).map((item) => row(item, false)).join('');
      const subs = (group.subgroups || []).map((subgroup) => {
        const rows = subgroup.items.filter(matches).map((item) => row(item, true)).join('');
        return rows ? `<div class="menu-subgroup">${escapeHtml(subgroup.label)}</div>${rows}` : '';
      }).join('');
      return own || subs ? `<div class="menu-group">${escapeHtml(group.label)}</div>${own}${subs}` : '';
    }).join('') || '<p class="cover-note">No page matches.</p>';
  }

  function openMenu(open) {
    menuPanel.hidden = !open;
    menuButton.setAttribute('aria-expanded', String(open));
    if (open) {
      menuSearch.value = '';
      renderMenu();
      menuSearch.focus();
      menuList.querySelector('.menu-item.active')?.scrollIntoView({ block: 'nearest' });
    }
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>\"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character]);
  }

  function visibleViews() {
    return Array.from(document.querySelectorAll('.view-options input:checked')).map((input) => input.value);
  }

  // One desktop and one phone preview side by side.
  const isPair = (views) => views.length === 2 && views.some((key) => !viewDefinitions[key].phone) && views.some((key) => viewDefinitions[key].phone);

  function layoutCanvas(views) {
    canvas.style.gridTemplateColumns = '';
    canvas.style.gridTemplateRows = '';
    canvas.style.justifyContent = '';
    if (views.length >= 3 && splits.rows) canvas.style.gridTemplateRows = `minmax(0, ${splits.rows}fr) minmax(0, ${1 - splits.rows}fr)`;
    if (isPair(views) && !focusMode) {
      // The same height for both, as tall as fits (never above the phone's 844 px), centered.
      // A preview adds 16 px across (border and padding) and 69 px down (the canvas's padding,
      // the label, borders and padding); the canvas has 10 px padding and a 10 px gap.
      const desktopIndex = views.findIndex((key) => !viewDefinitions[key].phone);
      const desktop = viewDefinitions[views[desktopIndex]];
      const phone = viewDefinitions[views[1 - desktopIndex]];
      const desktopRatio = desktop.width / desktop.height;
      const phoneRatio = phone.width / phone.height;
      const height = Math.max(1, Math.min(canvas.clientHeight - 69, phone.height, (canvas.clientWidth - 62) / (desktopRatio + phoneRatio)));
      const widths = [Math.floor(desktopRatio * height) + 16, Math.floor(phoneRatio * height) + 16];
      canvas.style.gridTemplateColumns = views.map((_, index) => `${index === desktopIndex ? widths[0] : widths[1]}px`).join(' ');
      canvas.style.justifyContent = 'center';
    } else if (views.length >= 2 && splits.columns) {
      // Set by dragging the line between the previews.
      canvas.style.gridTemplateColumns = `minmax(0, ${splits.columns}fr) minmax(0, ${1 - splits.columns}fr)`;
    }
    placeSplitHandles(views);
  }

  // ---- Resizing: drag the line between the previews, or the edge of the page list or the
  // code panel. Double-click a line to put it back. Kept in this browser.
  const splits = { code: null, columns: null, rows: null };
  try { Object.assign(splits, JSON.parse(localStorage.getItem('studio-splits') || '{}')); } catch {}

  function applyShellSplits() {
    const shellElement = document.querySelector('.studio-shell');
    if (splits.code) shellElement.style.setProperty('--code-w', `${splits.code}px`); else shellElement.style.removeProperty('--code-w');
  }

  function placeSplitHandles(views) {
    const columns = canvas.querySelector('[data-split="columns"]');
    const rows = canvas.querySelector('[data-split="rows"]');
    if (!columns || !rows) return;
    columns.hidden = views.length < 2 || (isPair(views) && !focusMode);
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
      if (kind === 'code') splits.code = Math.round(clamp(shellBox.right - moveEvent.clientX, 300, shellBox.width * .7));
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

  function closeMenu() {
    if (!menuPanel.hidden) openMenu(false);
  }

  // ---- Choosing a page ----
  function previewUrl(frameKey) {
    const list = selected?.type === 'post' && previewMode === 'tile' ? tileListOf(selected) : null;
    const url = new URL(list ? listUrl(list) : (selected?.url || '/'), window.location.origin);
    url.searchParams.set('studio-preview', `${Date.now()}-${frameKey}`);
    // Editing: the server keeps the page's scripts off, so the page is exactly what its template made.
    if (editing) url.searchParams.set('studio-edit', '1');
    if (list) url.hash = selected.id;
    return `${url.pathname}${url.search}${url.hash}`;
  }

  function kindLabel(item) {
    if (item.type === 'post') return `${item.kind}${item.link ? ' · Subtile' : ''}${item.draft ? ' · Draft' : ''}`;
    return item.group === 'bcv2' ? 'The Negotiator II' : 'Site';
  }

  function showSelected() {
    titleElement.textContent = selected.title;
    kindElement.textContent = kindLabel(selected);
    const home = selected.id === 'home';
    coverButton.hidden = selected.type !== 'post' && !home;
    coverButton.textContent = home ? 'Slots' : 'Cover';
    coverButton.title = home ? 'Which three articles and three projects the home page shows' : coverTitle;
    if (selected.type !== 'post' && !coverPanel.hidden) openCover(false);
    if (home) { if (!homePanel.hidden) renderHome(); } else openHome(false);
  }

  // ---- The home page's slots: three articles and three projects, each saved at once.
  function openHome(open = true) {
    if (open && selected?.id !== 'home') return;
    homePanel.hidden = !open;
    if (selected?.id === 'home') coverButton.setAttribute('aria-pressed', String(open));
    if (open) renderHome();
  }

  function renderHome() {
    const picked = site?.home || {};
    const section = (list, label) => {
      const options = [...(site?.order?.[list] || []).map((slug) => items.find((item) => item.type === 'post' && item.id === slug)).filter(Boolean), ...(list === 'projects' ? items.filter((item) => item.link) : [])];
      const slots = ['First', 'Second', 'Third'].map((name, index) => {
        const value = picked[list]?.[index] || '';
        return `<label class="field">${name}<select data-home-slot="${list}">${[`<option value="">Next on the list</option>`, ...options.map((item) => `<option value="${escapeHtml(item.id)}"${item.id === value ? ' selected' : ''}>${escapeHtml(item.title)}${item.link ? ' (subtile)' : ''}${item.draft ? ' (draft)' : ''}</option>`)].join('')}</select></label>`;
      }).join('');
      return `<section class="cover-section"><h3>${label}</h3>${slots}</section>`;
    };
    homeBody.innerHTML = `${section('articles', 'Articles')}${section('projects', 'Projects and open source')}<p class="cover-note">Next on the list: the highest on that list that isn't on the home page yet. Drafts don't show on the live site.</p>`;
  }

  async function saveHome() {
    const slots = (list) => Array.from(homeBody.querySelectorAll(`[data-home-slot="${list}"]`), (select) => select.value);
    try {
      setState('Saving the home page and rebuilding…', 'busy');
      await api('/api/home', { method: 'POST', body: JSON.stringify({ articles: slots('articles'), projects: slots('projects') }) });
      await refreshSite(false);
      reselect();
      setState('Home page saved locally', 'good');
      refreshChangeCount();
    } catch (error) {
      setState('Saving the home page failed', 'bad');
      showToast(error.message, { stay: true });
    }
    renderHome();
    rememberFrameViews();
    renderFrames();
  }

  // `previewMode`: for an article or project, 'page' shows its page, 'tile' its tile on its list.
  function selectItem(item, options = {}) {
    if (!item) return;
    closeMenu();
    const mode = item.type === 'post' ? options.previewMode || 'page' : 'page';
    if (item === selected && mode === previewMode) return;
    if (dirty) {
      // Unsaved writing stays as a draft for that page; unsaved Cover settings need a yes.
      const kept = wysiwyg.isDirty() && writeDraft();
      const lost = coverDirty || (wysiwyg.isDirty() && !kept);
      if (lost && !window.confirm(coverDirty ? `Throw away the unsaved Cover changes for ${selected.title}?` : 'Discard the unsaved changes on this page?')) return;
      if (kept) showToast(`Draft kept for ${selected.title}. It comes back when you edit that page.`);
    }
    selected = item;
    try { localStorage.setItem('studio-selected', item.id); } catch {}
    editing = false;
    coverDirty = false;
    wysiwyg.reset();
    previewMode = mode;
    cover = item.type === 'post' ? coverFrom(item) : null;
    tileList = null;
    resetCoverSteps();
    picking = null;
    showSelected();
    editButton.textContent = 'Edit';
    editButton.disabled = false;
    if (item.source && !codePanel.hidden && !code.dirty) openSource(item.source).catch((error) => showToast(error.message, { stay: true }));
    formatbar.hidden = true;
    contextBar.hidden = true;
    photoPop.hidden = true;
    if (!coverPanel.hidden) openCover(true);
    setDirty(false);
    renderFrames();
    setState(readDraft() ? 'Draft kept · click Edit to continue it' : 'Saved locally', readDraft() ? 'busy' : 'good');
    updateToolbar();
    updateRevert();
  }

  // ---- The Cover panel: where an article's or project's photo shows, and how. Each place has
  // its own settings in posts.json `variants`: 'dedicated' (the top of its page), 'shared' (its
  // tile on the Articles or Projects page) and 'more' (its card in More).
  const PLACEMENTS = ['outside', 'top', 'bottom', 'left', 'right', 'fade'];
  const PLACEMENT_NAMES = { outside: 'Out', top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right', fade: 'Fade' };
  const PLACEMENT_TITLES = {
    outside: 'Kind, date and title under the photo',
    top: 'Over the photo, at the top',
    bottom: 'Over the photo, at the bottom',
    left: 'Over the photo, on the left',
    right: 'Over the photo, on the right',
    fade: 'Over the photo, on a soft fade'
  };
  // A place shows the whole photo in a frame: its box on the page (Whole: the photo's own shape).
  const FRAMES = [['natural', 'Whole', 'The frame takes the photo\'s shape'], ['wide', '16:9', 'A 16:9 frame'], ['landscape', '4:3', 'A 4:3 frame'], ['portrait', '3:4', 'A 3:4 frame, upright'], ['free', 'Free', 'A frame of the shape you set']];
  const ASPECT_RATIOS = { wide: 16 / 9, landscape: 4 / 3, portrait: 3 / 4 };
  // A More card's frame is always 16:10, and the link preview's 1200 × 630.
  const FIXED_FRAMES = { more: 16 / 10, share: 1200 / 630 };
  const PLACE_NAMES = { dedicated: 'Top of the page', shared: 'Tile', more: 'More', share: 'Link preview' };
  // Which photo slot is showing the page's photos to pick from, and those photos.
  let picking = null;
  let pagePhotoCache = null;
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const placementOf = (variant) => (PLACEMENTS.includes(variant?.titlePlacement) ? variant.titlePlacement : '');
  const numberOr = (value, fallback) => (value === '' || value === null || value === undefined || !Number.isFinite(Number(value)) ? fallback : Number(value));
  const cssValue = (value) => String(value || '').replace(/["\\\n]/g, '');

  function coverFrom(item) {
    const entry = item.entry || {};
    return {
      image: entry.image || '',
      alt: entry.alt || '',
      variants: copy(entry.variants || {}),
      tile: { separate: Boolean(entry.tile?.separate), image: entry.tile?.image || '', alt: entry.tile?.alt || '', photoWidth: numberOr(entry.tile?.photoWidth, 50) },
      share: { image: entry.share?.image || '', alt: entry.share?.alt || '' },
      date: entry.date || '',
      summary: entry.summary || '',
      repo: entry.repo || '',
      repoText: entry.repoText || '',
      subtiles: copy(entry.subtiles || []),
      discussion: discussionText(entry.discussion),
      title: entry.title || '',
      link: entry.url || '',
      kind: entry.kind || '',
      draft: Boolean(entry.draft)
    };
  }

  // The Discussion fields as the panel shows them: replies one link per line; LinkedIn comments
  // as blocks split by a blank line, "Name | link" then the text.
  function discussionText(saved = {}) {
    return {
      x: saved.x || '',
      linkedin: saved.linkedin || '',
      replies: (saved.replies || []).join('\n'),
      quotes: (saved.quotes || []).map((quote) => `${quote.name}${quote.url ? ` | ${quote.url}` : ''}\n${quote.text}`).join('\n\n')
    };
  }

  const tileImage = () => (cover.tile.separate ? cover.tile.image || cover.image : cover.image);
  // More shows what the tile shows: the key photo, or the tile's own photo (morePhoto in
  // .eleventy.js).
  const moreImage = () => tileImage() || cover.tile.image;
  // The link preview shows its own photo, or the key photo, or the tile's (posts.11tydata.js).
  const shareImage = () => cover.share.image || cover.image || cover.tile.image;
  const imageFor = (mode) => ({ dedicated: cover.image, shared: tileImage(), share: shareImage() })[mode] ?? moreImage();
  // A tile that's the same as its page shows, and changes, the page's settings.
  const targetMode = (mode) => (mode === 'shared' && !cover.tile.separate ? 'dedicated' : mode);
  // More and the link preview have one setting each, stored as desktop.
  const deviceKey = (mode, device) => (FIXED_FRAMES[mode] ? 'desktop' : device);

  // The same rules as the site's cropOf, coverView, tileView and moreView (.eleventy.js).
  const FRAME_KEYS = FRAMES.map(([value]) => value);
  function cropOf(variant = {}) {
    return {
      frameAspect: FRAME_KEYS.includes(variant.frameAspect) ? variant.frameAspect : 'natural',
      frameRatio: clamp(numberOr(variant.frameRatio, 1), .3, 3),
      cropZoom: clamp(numberOr(variant.cropZoom, 1), .2, 5),
      cropX: clamp(numberOr(variant.cropX, 50), 0, 100),
      cropY: clamp(numberOr(variant.cropY, 50), 0, 100),
      cropFill: variant.cropFill === 'match' ? 'match' : 'blank',
      cropColor: /^#[0-9a-f]{6}$/i.test(variant.cropColor || '') ? variant.cropColor : '#252525'
    };
  }
  const CROP_FIELDS = Object.keys(cropOf());
  // Beside a portrait photo, the title is outside it.
  const effectivePlacement = (view) => (view.layout === 'portrait' ? 'outside' : view.titlePlacement);

  function viewOf(mode, device) {
    const variant = cover.variants?.[mode]?.[deviceKey(mode, device)] || {};
    if (FIXED_FRAMES[mode]) {
      const view = cropOf(variant);
      // A link preview starts as LinkedIn and X show a photo: covering the frame, centered.
      if (mode === 'share' && variant.cropZoom === undefined) view.cropZoom = fillZoom(boxOf(view, naturalOf(imageFor(mode)), FIXED_FRAMES.share));
      return view;
    }
    if (mode === 'shared' && !cover.tile.separate) return viewOf('dedicated', device);
    const page = mode === 'dedicated' && device === 'desktop';
    return {
      titlePlacement: placementOf(variant) || (mode === 'shared' ? effectivePlacement(viewOf('dedicated', device)) : 'outside'),
      layout: page && variant.layout === 'portrait' ? 'portrait' : 'landscape',
      photoWidth: page ? clamp(numberOr(variant.photoWidth, 50), 25, 75) : 50,
      ...cropOf(variant)
    };
  }

  // A place's settings for a screen; `create` stores them so they can be changed.
  function variantOf(mode, device, create = false) {
    const target = targetMode(mode);
    const key = deviceKey(target, device);
    const view = viewOf(target, key);
    if (!create) return view;
    const saved = cover.variants[target]?.[key] || {};
    const values = Object.fromEntries(CROP_FIELDS.map((field) => [field, view[field]]));
    if (placementOf(saved)) values.titlePlacement = saved.titlePlacement;
    if (saved.layout) values.layout = saved.layout;
    if (saved.photoWidth !== undefined) values.photoWidth = view.photoWidth;
    cover.variants[target] ||= {};
    cover.variants[target][key] = values;
    return values;
  }

  // A photo's width over its height, once it has loaded (0 until then; the views refresh then).
  const photoRatios = new Map();
  function naturalOf(src) {
    if (!src) return 0;
    if (photoRatios.has(src)) return photoRatios.get(src);
    photoRatios.set(src, 0);
    const image = new Image();
    image.onload = () => {
      photoRatios.set(src, image.naturalWidth / image.naturalHeight || 0);
      refreshCropViews();
    };
    image.src = src;
    return 0;
  }

  // A photo in its frame, as the site draws it: the frame's width over its height (`ratio`, 0
  // while not known), the photo's (`piece`), whether it's cropped or placed at all (`crop`),
  // and its size in the frame (`w`, `h`: fractions of the frame's width and height).
  function boxOf(view, natural, fixedFrame = 0) {
    const frame = fixedFrame || (view.frameAspect === 'natural' ? natural : view.frameAspect === 'free' ? view.frameRatio : ASPECT_RATIOS[view.frameAspect]);
    const plain = !fixedFrame && view.frameAspect === 'natural' && view.cropZoom === 1;
    const shape = natural || frame;
    return {
      ratio: frame || 0,
      piece: shape || 0,
      crop: Boolean(frame) && !plain && (Boolean(natural) || !fixedFrame),
      w: frame ? view.cropZoom * Math.min(1, shape / frame) : 1,
      h: frame ? view.cropZoom * Math.min(1, frame / shape) : 1
    };
  }
  // The zoom at which the photo just covers its frame (rounded up, so no hairline shows).
  const fillZoom = (box) => (box.ratio && box.piece ? Math.ceil(Math.max(box.piece / box.ratio, box.ratio / box.piece) * 1000) / 1000 : 1);
  const placeBoxOf = (mode, device) => boxOf(variantOf(mode, device), naturalOf(imageFor(mode)), FIXED_FRAMES[mode] || 0);

  function setPlacement(mode, device, value) {
    const target = targetMode(mode);
    cover.variants[target] ||= {};
    cover.variants[target][device] = { ...(cover.variants[target][device] || {}), titlePlacement: value };
  }

  function markCover() {
    coverDirty = true;
    setDirty(wysiwyg.isDirty());
    clearTimeout(coverSteps.timer);
    coverSteps.timer = setTimeout(commitCoverStep, 450);
    showCoverSteps();
  }

  // Undo and Redo in the Cover panel. A change and whatever follows it within half a second (a
  // drag, a slider, typing) is one step. Saving, Cancel and choosing another page start afresh.
  let coverSteps = { back: [], forward: [], last: '', timer: 0 };
  function resetCoverSteps() {
    clearTimeout(coverSteps.timer);
    coverSteps = { back: [], forward: [], last: cover ? JSON.stringify(cover) : '', timer: 0 };
    showCoverSteps();
  }
  function commitCoverStep() {
    clearTimeout(coverSteps.timer);
    coverSteps.timer = 0;
    const now = cover ? JSON.stringify(cover) : '';
    if (now !== coverSteps.last) {
      coverSteps.back.push(coverSteps.last);
      coverSteps.forward = [];
      coverSteps.last = now;
    }
    showCoverSteps();
  }
  function stepCover(direction) {
    commitCoverStep();
    const [from, to] = direction < 0 ? [coverSteps.back, coverSteps.forward] : [coverSteps.forward, coverSteps.back];
    if (!from.length) { showToast(direction < 0 ? 'Nothing to undo in the Cover.' : 'Nothing to redo in the Cover.'); return; }
    to.push(coverSteps.last);
    coverSteps.last = from.pop();
    cover = JSON.parse(coverSteps.last);
    coverDirty = coverSteps.last !== JSON.stringify(coverFrom(selected));
    setDirty(wysiwyg.isDirty());
    renderCover();
    renderPlaceTools();
    renderLinkCard();
    refreshCropViews();
    showCoverSteps();
  }
  function showCoverSteps() {
    const undo = coverPanel.querySelector('[data-cover-undo]');
    const redo = coverPanel.querySelector('[data-cover-redo]');
    if (undo) undo.disabled = !coverSteps.back.length && !coverSteps.timer;
    if (redo) redo.disabled = !coverSteps.forward.length || Boolean(coverSteps.timer);
  }

  // After a change: the side panel's controls, the crop editors, the previews and the expanded
  // view's places all show it. `controls: false` during a drag keeps the controls as they are.
  function coverChanged(mode, { controls = true } = {}) {
    markCover();
    if (mode && !coverPanel.classList.contains('expanded')) showPlace(mode);
    if (controls) { renderCover(); renderPlaceTools(); }
    refreshCropViews();
  }

  // In the side panel, the previews follow what's being changed: the page or the tile.
  function showPlace(mode) {
    if (mode === 'shared' || (mode === 'dedicated' && (selected.own || (previewMode === 'tile' && !cover.tile.separate)))) setPreviewMode('tile');
    else if (mode === 'dedicated') setPreviewMode('page');
  }

  // Which of the post's places the previews show: its page, or its tile on its list.
  function setPreviewMode(mode) {
    if (selected?.type !== 'post' || previewMode === mode) return;
    if (mode === 'tile' && !listOf(selected)) { showToast('This page isn\'t on the Articles or Projects page, so it has no tile.'); return; }
    if (editing && wysiwyg.isDirty()) { showToast('Save or revert your edits on the page first. The previews would switch to another page.'); return; }
    previewMode = mode;
    if (editing) wysiwyg.reset();
    coverBody.querySelectorAll('[data-cover-show]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.coverShow === previewMode)));
    renderFrames();
  }

  function openCover(open = true) {
    if (open && selected?.type !== 'post') return;
    coverPanel.hidden = !open;
    coverButton.setAttribute('aria-pressed', String(open));
    if (!open) { picking = null; setExpanded(false, false); return; }
    let expanded = false;
    try { expanded = localStorage.getItem('studio-cover-expanded') === '1'; } catch {}
    setExpanded(expanded, false);
    // The Negotiator II's page has a layout of its own: what the panel sets shows on its tile.
    if (selected.own && !expanded) setPreviewMode('tile');
  }

  function photoActions(which, set) {
    const act = (name, label, title) => `<button type="button" data-photo-act="${name}" data-photo-for="${which}" title="${escapeHtml(title)}">${label}</button>`;
    return `<div class="cover-actions">${act('choose', 'Choose…', 'Upload a photo. It\'s resized to WebP.')}${act('pick', picking === which ? 'Hide photos' : selected?.link ? 'From the tile' : 'From the page', selected?.link ? 'Use a photo from the tile it sits under or its subtiles' : 'Use a photo that\'s on the page')}${set ? act('remove', 'Remove', 'No photo here') : ''}</div>`;
  }

  // A photo slot: `shown` is the photo in use, `set` the one chosen for this slot (if any). The
  // link preview's thumbnail is the preview itself, cropped.
  function photoBlock(which, shown, set, alt, note) {
    const thumb = which === 'share' && shown
      ? `<div class="thumb thumb-preview" data-crop-view data-mode="share" data-device="desktop"><div class="crop-frame" style="${frameStyle('share', 'desktop', false)}"><img src="${escapeHtml(shown)}" alt=""></div></div>`
      : `<div class="thumb">${shown ? `<img src="${escapeHtml(shown)}" alt="">` : 'No photo'}</div>`;
    const altField = set ? `<label class="field">Description (alt text)<input type="text" value="${escapeHtml(alt)}" placeholder="Describe the photo" data-cover-input="${which}Alt"></label>` : '';
    return `<div class="cover-photo">${thumb}<div>${photoActions(which, set)}${note ? `<p class="cover-note">${note}</p>` : ''}</div></div>${altField}${picking === which ? pagePhotosHtml(which) : ''}`;
  }

  function pagePhotosHtml(which) {
    const photos = pagePhotoCache?.id === selected.id ? pagePhotoCache.photos : null;
    if (!photos) return '<p class="cover-note">Finding the photos on the page…</p>';
    if (!photos.length) return '<p class="cover-note">This page has no photos yet.</p>';
    return `<div class="page-photos">${photos.map((photo, index) => `<button type="button" data-pick="${index}" data-photo-for="${which}" title="${escapeHtml(photo.alt || photo.src.split('/').pop())}"><img src="${escapeHtml(photo.src)}" alt=""></button>`).join('')}</div>`;
  }

  // The settings for one place on one screen, in the side panel and above each place in the
  // expanded view: the layout and photo width (the top of a page on desktop), where the title
  // goes (not beside a portrait photo) and the frame. A free frame has a shape slider. More and
  // the link preview have fixed frames.
  function buttonRow(classes, label, field, options, current, mode, device, disabled) {
    return `<div class="choice-row ${classes}"><span>${label}</span>${options.map(([value, text, title]) => `<button type="button" data-variant-field="${field}" data-mode="${mode}" data-device="${device}" data-value="${value}" class="${current === value ? 'active' : ''}" title="${escapeHtml(title)}"${disabled ? ' disabled' : ''}>${text}</button>`).join('')}</div>`;
  }

  function settingsRows(mode, device) {
    const view = variantOf(mode, device);
    const none = !imageFor(mode);
    const portrait = targetMode(mode) === 'dedicated' && device === 'desktop' && view.layout === 'portrait';
    const rows = [];
    if (mode === 'dedicated' && device === 'desktop' && !selected.own) {
      rows.push(buttonRow('two', 'Layout', 'layout', [['landscape', 'Landscape', 'The photo across the page, the title under it or over it'], ['portrait', 'Portrait', 'The photo on the left, the title beside it']], view.layout, mode, device, none));
      if (portrait) rows.push(`<label class="crop-slider"><span>Width</span><input type="range" min="25" max="75" step="1" value="${view.photoWidth}" data-crop-width data-mode="${mode}" data-device="${device}" aria-label="The photo's share of the width"><output data-width-output data-mode="${mode}" data-device="${device}">${Math.round(view.photoWidth)}%</output></label>`);
    }
    if (!FIXED_FRAMES[mode] && !portrait) rows.push(buttonRow('six', 'Title', 'titlePlacement', PLACEMENTS.map((value) => [value, PLACEMENT_NAMES[value], PLACEMENT_TITLES[value]]), view.titlePlacement, mode, device, none));
    if (!FIXED_FRAMES[mode]) {
      rows.push(buttonRow('five', 'Frame', 'frameAspect', FRAMES, view.frameAspect, mode, device, none));
      if (view.frameAspect === 'free') rows.push(shapeRow(mode, device));
    }
    return rows.join('');
  }

  const ratioText = (ratio) => `${Number(ratio).toFixed(2)} : 1`;

  // A free frame's width over its height.
  function shapeRow(mode, device) {
    const value = variantOf(mode, device).frameRatio;
    return `<label class="crop-slider"><span>Shape</span><input type="range" min=".4" max="2.5" step=".01" value="${value}" data-crop-ratio data-mode="${mode}" data-device="${device}" aria-label="The frame's width over its height"><output data-ratio-output data-mode="${mode}" data-device="${device}">${ratioText(value)}</output></label>`;
  }

  // Zoom 1 fits the whole photo in the frame; Fill makes it just cover the frame.
  // The slider is logarithmic, from 0.2 to 5.
  function zoomRow(mode, device) {
    const view = variantOf(mode, device);
    const attributes = `data-mode="${mode}" data-device="${device}"`;
    return `<div class="crop-row crop-zoom"><span>Zoom</span><button type="button" data-zoom-step="-1" ${attributes} aria-label="Zoom out">−</button><input type="range" min="-1.61" max="1.61" step=".005" value="${Math.log(view.cropZoom)}" data-crop-zoom ${attributes} aria-label="Zoom"><button type="button" data-zoom-step="1" ${attributes} aria-label="Zoom in">+</button><button type="button" data-zoom-to="fit" ${attributes} title="The whole photo inside the frame">Fit</button><button type="button" data-zoom-to="fill" ${attributes} title="The photo just covers the frame">Fill</button></div>`;
  }

  function placeBox(mode, device, label) {
    return `<div class="cover-crop"><strong>${label}</strong>${settingsRows(mode, device)}${imageFor(mode) ? cropControls(variantOf(mode, device), mode, device) : ''}</div>`;
  }

  // The Cover panel's sections. In the side panel they stack. In the expanded view each place's
  // photo and options sit above that place, and the rest follow the places, so every option is
  // in one area (fillPlaceOptions).
  let coverParts = null;
  function renderCover() {
    if (!cover || selected?.type !== 'post') return;
    const own = selected.own;
    const list = listOf(selected);
    const listName = list === 'projects' ? 'Projects' : 'Articles';
    const expanded = coverPanel.classList.contains('expanded');
    coverPanel.querySelector('[data-cover-kind]').textContent = `Cover · ${selected.kind}`;
    coverPanel.querySelector('[data-cover-name]').textContent = selected.title;
    const show = (mode, label) => (expanded ? '' : `<button type="button" data-cover-show="${mode}" aria-pressed="${previewMode === mode}">${label}</button>`);
    // In the expanded view, each place's own controls are above it.
    const boxes = (mode) => (expanded || !imageFor(mode) ? '' : placeBox(mode, 'desktop', 'Desktop') + placeBox(mode, 'mobile', 'Phone'));
    const item = selected.link;
    // Each section: the place it goes above in the expanded view (null: after the places), its
    // title, its body, and its heading there.
    const sections = [];
    const add = (place, title, body, short = '') => sections.push({ place, title, body, short });
    add(item ? 'share' : own ? 'shared' : 'dedicated', `${own || item ? 'Photo' : 'Key photo'}${own || item ? '' : show('page', 'Show the page')}`, `${photoBlock('key', cover.image, cover.image, cover.alt, item
      ? 'On its subtiles and on the home page, cropped below.'
      : own
        ? `On its tile on the ${listName} page and in More. The page itself has a layout of its own.`
        : 'At the top of the page, on its tile and in More.')}${item ? '' : boxes('dedicated')}`, own || item ? 'Photo' : 'Key photo');
    if (list) {
      const separate = cover.tile.separate;
      const photo = separate ? photoBlock('tile', tileImage(), cover.tile.image, cover.tile.alt, cover.tile.image ? '' : 'Uses the key photo.') : '';
      // The expanded view has the same choice as buttons in the tile's heading.
      const radios = expanded && !own ? '' : `<label class="check"><input type="radio" name="tile-separate" value="0" data-tile-separate${separate ? '' : ' checked'}> Same as ${own ? 'above' : 'the top of the page'}</label>
        <label class="check"><input type="radio" name="tile-separate" value="1" data-tile-separate${separate ? ' checked' : ''}> Its own photo, title placement and crop</label>`;
      add('shared', `Tile on the ${listName} page${show('tile', 'Show the tile')}`, `${radios}
        <label class="field"><span>Photo width on wide screens: <output data-tile-width>${cover.tile.photoWidth}%</output></span><input type="range" min="25" max="75" step="1" value="${cover.tile.photoWidth}" data-cover-input="tilePhotoWidth"></label>
        ${photo}${separate ? boxes('shared') : ''}`, separate ? 'Its photo' : '');
      if (selected.lists?.includes('projects')) add(null, null, subtilesSection());
      if (!expanded && !cover.draft && moreImage()) add('more', 'More', `<p class="cover-note">Its card at the bottom of other pages.</p>${placeBox('more', 'desktop', 'Desktop and phone')}`);
    }
    if (!own) {
      // The page's link preview: its own photo, or the key photo, or the tile's. Its crop makes a
      // 1200 × 630 image when saved (renderLinkPreview in tools/studio-server.js).
      if (item) {
        if (!expanded) add('share', 'Photo on its tile', `<p class="cover-note">1200 × 630, on its subtiles and on the home page.</p>${shareImage() ? placeBox('share', 'desktop', 'Crop') : ''}`);
      } else add('share', 'Link preview', `${photoBlock('share', shareImage(), cover.share.image, cover.share.alt, shareNote())}${shareImage() && !expanded ? placeBox('share', 'desktop', 'Crop') : ''}`, 'Its photo');
    }
    if (!own && !item) {
      add(null, 'Discussion', `<p class="cover-note">Shown under the page, with links to both posts.</p>
      <label class="field">Its post on X<input type="url" value="${escapeHtml(cover.discussion.x)}" placeholder="https://x.com/…/status/…" data-cover-input="discussion.x"></label>
      <label class="field">Its post on LinkedIn<input type="url" value="${escapeHtml(cover.discussion.linkedin)}" placeholder="https://www.linkedin.com/…" data-cover-input="discussion.linkedin"></label>
      <label class="field">Replies on X to show, one link per line<textarea data-cover-input="discussion.replies" placeholder="https://x.com/…/status/…">${escapeHtml(cover.discussion.replies)}</textarea><small>Open a reply on X and copy its address. The site shows its text through X's free embed.</small></label>
      <label class="field">LinkedIn comments to quote<textarea data-cover-input="discussion.quotes" rows="5" placeholder="Name | link to the comment&#10;The comment">${escapeHtml(cover.discussion.quotes)}</textarea><small>LinkedIn doesn't let sites show comments, and its terms need the author's permission to copy one. Quote only comments whose authors said yes. A blank line between comments.</small></label>`);
    }
    add(null, 'Details', `
      ${item ? `<label class="field">Title<input type="text" value="${escapeHtml(cover.title)}" data-cover-input="title"></label>
      <label class="field">Link<input type="url" value="${escapeHtml(cover.link)}" placeholder="https://…" data-cover-input="link"><small>Where its tile goes.</small></label>` : ''}
      <label class="field">Date<input type="date" value="${escapeHtml(cover.date)}" data-cover-input="date"></label>
      <label class="field">${item ? 'What it includes, on its tile' : 'Summary, under the title on its tile'}<textarea data-cover-input="summary">${escapeHtml(cover.summary)}</textarea></label>
      ${selected.lists?.[0] === 'articles' && !selected.lists.includes('projects') ? '' : `<label class="field">Label on its tile<select data-cover-input="kind"><option value=""${cover.kind ? '' : ' selected'}>Automatic: ${cover.repo ? 'Open source' : 'Project'}</option><option value="Project"${cover.kind === 'Project' ? ' selected' : ''}>Project</option><option value="Open source"${cover.kind === 'Open source' ? ' selected' : ''}>Open source</option></select><small>Automatic says Open source when it has a repository.</small></label>`}
      <label class="field">GitHub repository<input type="url" value="${escapeHtml(cover.repo)}" placeholder="https://github.com/…" data-cover-input="repo"><small>On the Projects page, a repository makes the label Open source and adds a GitHub button to the tile.</small></label>
      ${item ? '' : `<label class="field">GitHub button text<input type="text" value="${escapeHtml(cover.repoText)}" placeholder="View on GitHub" maxlength="60" data-cover-input="repoText"><small>On the top of its page and on its tile. Empty: View on GitHub.</small></label>`}
      <label class="check"><input type="checkbox" data-cover-input="draft"${cover.draft ? ' checked' : ''}> Draft: in Studio only, not on the live site</label>
      ${own ? '' : `<button type="button" class="cover-delete" data-cover-delete>Delete this ${item ? 'subtile' : selected.kind === 'Article' ? 'article' : 'project'}…</button>`}`);
    const sectionHtml = ({ title, body }) => (title === null ? body : `<section class="cover-section"><h3>${title}</h3>${body}</section>`);
    if (expanded) {
      coverParts = { rest: '' };
      sections.forEach(({ place, title, body, short }) => {
        if (place) coverParts[place] = `${coverParts[place] || ''}<div class="place-option">${short ? `<h4>${short}</h4>` : ''}${body}</div>`;
        else coverParts.rest += sectionHtml({ title, body });
      });
      coverBody.innerHTML = '';
      fillPlaceOptions();
      return;
    }
    coverParts = null;
    coverBody.innerHTML = sections.map(sectionHtml).join('');
    bindCropEditors(coverBody);
    placeCropViews(coverBody);
  }

  function placeCropViews(root) {
    root.querySelectorAll('[data-crop-view]').forEach((view) => {
      const image = view.querySelector('img');
      if (image.complete) placeCropImage(view); else image.addEventListener('load', () => placeCropImage(view), { once: true });
    });
  }

  // The expanded view: each place's photo and options above it, then subtiles, discussion and
  // details. Filled again when the places are rebuilt.
  function fillPlaceOptions() {
    if (!coverParts || !coverPanel.classList.contains('expanded')) return;
    placesElement.querySelectorAll('[data-place-options]').forEach((slot) => {
      slot.innerHTML = coverParts[slot.dataset.placeOptions] || '';
      slot.hidden = !slot.innerHTML;
    });
    const rest = placesElement.querySelector('[data-place-sections]');
    if (rest) rest.innerHTML = coverParts.rest;
    placesElement.querySelectorAll('[data-place-options], [data-place-sections]').forEach(placeCropViews);
  }

  // Subtiles: small links under the tile on the Projects page, to pages of this site or to
  // GitHub (subtilesOf in .eleventy.js).
  const GITHUB_MARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .8a11.4 11.4 0 0 0-3.6 22.2c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1.1-.8.1-.8.1-.8 1.2.1 1.9 1.3 1.9 1.3 1.1 1.9 2.9 1.3 3.6 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.2 11.2 0 0 1 6 0C17.5 4.3 18.5 4.6 18.5 4.6c.6 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .4.2.7.8.6A11.4 11.4 0 0 0 12 .8Z"/></svg>';
  function subtileInfo(item) {
    if (item.post) {
      const sub = items.find((each) => each.type === 'post' && each.id === item.post);
      if (!sub) return { kind: 'Missing', title: item.post };
      const entry = sub.entry || {};
      const title = entry.tile?.[sub.kind === 'Article' ? 'articles' : 'projects']?.title || sub.title;
      return { kind: sub.kind, title, href: sub.href || sub.url, photo: entry.share?.preview || entry.share?.image || entry.image || entry.tile?.image || '', text: item.text || (sub.link ? entry.summary || '' : ''), draft: sub.draft, repo: !sub.link && sub.kind === 'Open source' ? entry.repo : '', github: sub.link && /^https:\/\/github\.com\//.test(sub.href || ''), link: sub.link };
    }
    let address = null;
    try { address = new URL(item.url); } catch {}
    const github = address?.hostname === 'github.com';
    const name = !address ? item.url : github ? address.pathname.replace(/^\/+|\/+$/g, '') : address.hostname.replace(/^www\./, '');
    return { kind: github ? 'Open source' : 'Link', title: item.title || name, name, href: item.url, github, photo: item.photo || '', text: item.text || '' };
  }

  // Photos a link subtile can show: each page's link preview (or key photo), and any photo a
  // subtile already uses.
  function subtilePhotos() {
    const photos = new Map();
    items.filter((each) => each.type === 'post').forEach((each) => {
      const entry = each.entry || {};
      const src = entry.share?.preview || entry.share?.image || entry.image || entry.tile?.image;
      if (src && !photos.has(src)) photos.set(src, each.title);
    });
    items.filter((each) => each.type === 'post').forEach((each) => (each.entry?.subtiles || []).forEach((sub) => { if (sub.photo && !photos.has(sub.photo)) photos.set(sub.photo, sub.title || sub.photo.split('/').pop()); }));
    return photos;
  }

  function subtilesSection() {
    const photos = subtilePhotos();
    const rows = cover.subtiles.map((item, index) => {
      const info = subtileInfo(item);
      const name = item.post
        ? `<span class="subtile-name" title="${escapeHtml(info.title)}">${escapeHtml(info.title)}${info.draft ? ' <small>Draft</small>' : ''}</span>`
        : `<input type="text" value="${escapeHtml(item.title || '')}" placeholder="${escapeHtml(info.name)}" data-subtile-title="${index}" aria-label="Title for ${escapeHtml(item.url)}" title="${escapeHtml(item.url)}">`;
      const text = `<input class="subtile-text-field" type="text" value="${escapeHtml(item.text || '')}" placeholder="${info.link ? 'What it includes (empty: its own text)' : 'What it includes'}" data-subtile-text="${index}" aria-label="What ${escapeHtml(info.title)} includes">`;
      const edit = item.post ? `<button type="button" data-subtile-edit="${index}" title="Edit its photo, title and text">Edit</button>` : '<span></span>';
      const photo = item.post ? '' : `<select class="subtile-photo-field" data-subtile-photo="${index}" aria-label="Photo for ${escapeHtml(info.title)}"><option value="">${info.github ? 'GitHub logo' : 'No photo'}</option>${[...photos].map(([src, label]) => `<option value="${escapeHtml(src)}"${src === item.photo ? ' selected' : ''}>Photo: ${escapeHtml(label)}</option>`).join('')}</select>`;
      return `<li><span class="subtile-kind">${escapeHtml(info.kind)}</span>${name}${edit}<button type="button" data-subtile-move="${index}" data-step="-1" title="Move up"${index ? '' : ' disabled'}>↑</button><button type="button" data-subtile-move="${index}" data-step="1" title="Move down"${index === cover.subtiles.length - 1 ? ' disabled' : ''}>↓</button><button type="button" data-subtile-remove="${index}" title="Remove">×</button>${text}${photo}</li>`;
    }).join('');
    const pages = items.filter((each) => each.type === 'post' && each.url).map((each) => `<option value="${escapeHtml(each.id)}">${escapeHtml(each.kind)} · ${escapeHtml(each.title)}</option>`).join('');
    return `<section class="cover-section"><h3>Subtiles on the Projects page</h3><p class="cover-note">Tiles under its tile, at 70% of its width: any article, project or subtile. <b>Add link</b> makes a subtile that lives here and goes to that link (a GitHub repository, say); <b>Edit</b> sets its photo, title and text, and it can go on the home page. Each has a line saying what it includes.</p>${rows ? `<ol class="subtile-list">${rows}</ol>` : ''}<div class="subtile-add"><select data-subtile-page aria-label="Add a page as a subtile"><option value="">Add a page…</option>${pages}</select></div><div class="subtile-add"><input type="url" value="" placeholder="${escapeHtml(cover.repo || 'https://github.com/…')}" data-subtile-url aria-label="Link for a subtile"><button type="button" data-subtile-add-link>Add link</button></div></section>`;
  }

  // Deletes the selected article or project, after saying what points to it. The server keeps
  // a backup first; it leaves the live site at the next publish.
  async function deletePost() {
    if (selected?.type !== 'post' || selected.own) return;
    const item = selected;
    const what = item.kind === 'Article' ? 'article' : 'project';
    try {
      const found = await api('/api/post/delete', { method: 'POST', body: JSON.stringify({ id: item.id, check: true }) });
      const notes = [];
      if (found.parents.length) notes.push(`Its subtiles under ${found.parents.join(', ')} go too.`);
      if (found.links.length) notes.push(`These link to it, and those links will lead nowhere: ${found.links.join(', ')}.`);
      if (!window.confirm(`Delete the ${what} "${item.title}"?\n\nIts page, its tile and its settings go, and its photos unless another page uses them.${notes.length ? `\n\n${notes.join('\n')}` : ''}\n\nStudio keeps a backup first (Publish › Backups). It leaves the live site when you publish.`)) return;
      setState('Deleting…', 'busy');
      const list = listOf(item);
      await api('/api/post/delete', { method: 'POST', body: JSON.stringify({ id: item.id }) });
      // What was unsaved on it goes with it.
      clearDraft(item);
      wysiwyg.dropUnsaved();
      wysiwyg.reset();
      coverDirty = false;
      setDirty(false);
      openCover(false);
      await refreshSite(false);
      selectItem(items.find((each) => each.id === (list === 'projects' ? 'projects' : 'articles')) || items[0], { previewMode: 'page' });
      refreshChangeCount();
      showToast(`Deleted "${item.title}". To get it back: Publish › Backups.`);
    } catch (error) {
      setState('Delete failed', 'bad');
      showToast(error.message, { stay: true });
    }
  }

  // "Add link": a subtile item that lives under this project (newLinkItem in the server). The
  // server adds it to this project's saved subtiles; unsaved Cover changes keep it too.
  async function addLinkItem(url) {
    try {
      setState('Adding the subtile…', 'busy');
      const { id } = await api('/api/post/link', { method: 'POST', body: JSON.stringify({ parent: selected.id, url }) });
      await refreshSite(false);
      reselect();
      if (!cover.subtiles.some((each) => each.post === id)) cover.subtiles.push({ post: id });
      renderCover();
      showSubtilePreview();
      setState('Subtile added', 'good');
      refreshChangeCount();
      showToast('Added. Its Edit button sets its photo, title and what it includes.');
    } catch (error) {
      setState('Adding failed', 'bad');
      showToast(error.message, { stay: true });
    }
  }

  // Controls on a project's subtiles in the previews, showing while the mouse is over them:
  // Edit (that page or subtile item, in its Cover panel), move, remove; and "+ Subtile…" on the
  // tile. They change the project's subtiles like its Cover panel does; save to keep them.
  function subtileToolsHtml(index, count, post) {
    return `<div class="studio-subtile-tools" data-studio-ui contenteditable="false">${post ? '<button type="button" data-subtile-tool="edit" title="Edit its photo, title and text">Edit</button>' : ''}<button type="button" data-subtile-tool="up" title="Move up"${index ? '' : ' disabled'}>↑</button><button type="button" data-subtile-tool="down" title="Move down"${index >= count - 1 ? ' disabled' : ''}>↓</button><button type="button" data-subtile-tool="remove" title="Take it off this project">×</button></div>`;
  }

  function subtileAddHtml() {
    const option = (each) => `<option value="${escapeHtml(each.id)}">${escapeHtml(each.title)}</option>`;
    const posts = items.filter((each) => each.type === 'post' && each.href);
    const group = (label, list) => (list.length ? `<optgroup label="${label}">${list.map(option).join('')}</optgroup>` : '');
    return `<div class="studio-subtile-add" data-studio-ui contenteditable="false"><select data-subtile-add aria-label="Add a subtile to this project"><option value="">+ Subtile…</option>${group('Articles', posts.filter((each) => each.kind === 'Article'))}${group('Projects', posts.filter((each) => each.kind !== 'Article' && !each.link))}${group('Subtiles', posts.filter((each) => each.link))}<option value="link">New link…</option></select></div>`;
  }

  function addSubtileTools(document, tile) {
    const subtiles = Array.from(tile.querySelectorAll(':scope > .subtiles > .subtile'));
    const refs = items.find((each) => each.type === 'post' && each.id === tile.dataset.tile)?.entry?.subtiles || [];
    subtiles.forEach((subtile) => {
      const index = Number(subtile.dataset.subtileIndex);
      subtile.insertAdjacentHTML('beforeend', subtileToolsHtml(index, refs.length, refs[index]?.post));
    });
    (tile.querySelector(':scope > .subtiles') || tile.querySelector(':scope > .tile-main') || tile).insertAdjacentHTML('beforeend', subtileAddHtml());
  }

  function subtileAction(parentSlug, action, index, value) {
    const parent = items.find((each) => each.type === 'post' && each.id === parentSlug);
    if (!parent) return;
    const refs = selected === parent && cover ? cover.subtiles : parent.entry?.subtiles || [];
    if (action === 'edit') {
      const target = items.find((each) => each.type === 'post' && each.id === refs[index]?.post);
      if (!target) return;
      selectItem(target, { previewMode: 'page' });
      if (selected === target) openCover(true);
      return;
    }
    if (selected !== parent) {
      selectItem(parent, { previewMode: 'tile' });
      if (selected !== parent) return;
    }
    if (coverPanel.hidden) openCover(true);
    if (action === 'newLink') { addLinkItem(value); return; }
    changeSubtiles((list) => {
      if (action === 'up' && index > 0) [list[index - 1], list[index]] = [list[index], list[index - 1]];
      else if (action === 'down' && index < list.length - 1) [list[index], list[index + 1]] = [list[index + 1], list[index]];
      else if (action === 'remove') list.splice(index, 1);
      else if (action === 'add' && value && !list.some((each) => each.post === value)) list.push({ post: value });
    });
    showToast('Changed this project\'s subtiles. Save to keep it.');
  }

  // Shows the tile on the Projects page, where subtiles are.
  function showSubtilePreview() {
    const changed = tileList !== 'projects';
    tileList = 'projects';
    if (coverPanel.classList.contains('expanded')) { if (changed) renderPlaces(); return; }
    if (previewMode !== 'tile') setPreviewMode('tile'); else if (changed) renderFrames();
  }

  function changeSubtiles(change) {
    change(cover.subtiles);
    showSubtilePreview();
    coverChanged(null);
  }

  // The tile's subtiles as they are now, in place of the built ones (a style rule hides those).
  function showSubtiles(tile, selector, rules) {
    if (tile.closest('[data-tile-list]')?.dataset.tileList !== 'projects') return;
    rules.push(`${selector} .subtiles:not([data-studio-cover]){display:none!important}`);
    const list = cover.subtiles.map((item, index) => ({ ...subtileInfo(item), index, post: item.post })).filter((info) => info.href);
    if (list.some((info) => info.href === cover.repo)) rules.push(`${selector} .tile-repo{display:none!important}`);
    if (!list.length) return;
    const box = tile.ownerDocument.createElement('div');
    box.className = 'subtiles';
    box.dataset.studioCover = '';
    box.contentEditable = 'false';
    box.innerHTML = list.map((info) => `<article class="subtile${info.github ? ' is-github' : ''}"><a class="subtile-link" href="${escapeHtml(info.href)}"><span class="subtile-photo">${info.photo ? `<img src="${escapeHtml(info.photo)}" alt="">${info.github ? `<span class="subtile-badge">${GITHUB_MARK}</span>` : ''}` : info.github ? GITHUB_MARK : ''}</span><span class="subtile-text"><span class="post-meta"><span class="post-kind">${escapeHtml(info.kind)}</span></span><span class="subtile-title">${escapeHtml(info.title)}</span>${info.text ? `<span class="subtile-included">${escapeHtml(info.text)}</span>` : ''}</span></a>${info.repo ? `<span class="subtile-repo">${GITHUB_MARK}</span>` : ''}${subtileToolsHtml(info.index, cover.subtiles.length, info.post)}</article>`).join('');
    tile.append(box);
  }

  // The photos on the selected page, largest file of each, for "From the page".
  // Where a photo uploaded in the Cover panel goes: the page's photo folder. A subtile item has
  // no page, so its photos go in the folder of the project it sits under.
  function photoFolderOf(item) {
    if (item.source) return item.source;
    if (item.link) return items.find((each) => each.type === 'post' && each.id === item.parent)?.source || 'src/projects.njk';
    return `src/posts/${item.id}.njk`;
  }

  // The photos on a built page, largest size of each, not those in its More cards.
  async function photosOnPage(url) {
    try {
      const html = await (await fetch(`${url}?studio-preview=photos-${Date.now()}`)).text();
      const page = new DOMParser().parseFromString(html, 'text/html');
      return Array.from(page.querySelectorAll('main img'))
        .filter((image) => !image.closest('[data-more]'))
        .map((image) => ({ src: largestSource(image), alt: image.getAttribute('alt') || '' }));
    } catch { return []; }
  }

  async function loadPagePhotos() {
    if (pagePhotoCache?.id === selected.id && pagePhotoCache.photos) return;
    const id = selected.id;
    pagePhotoCache = { id, photos: null };
    const photos = [];
    const seen = new Set();
    const add = (src, alt) => { if (src && src.startsWith('/assets/') && !seen.has(src)) { seen.add(src); photos.push({ src, alt: alt || '' }); } };
    if (selected.link) {
      // A subtile item has no page: the photos of the tile it sits under and of every subtile
      // there, itself included, and the photos on the pages they go to.
      const itemOf = (slug) => items.find((each) => each.type === 'post' && each.id === slug);
      const parent = itemOf(selected.parent);
      const refs = [...(parent?.entry?.subtiles || []), { post: id }];
      const fromEntry = (entry = {}) => { add(entry.image, entry.alt); add(entry.tile?.image, entry.tile?.alt); add(entry.share?.image, entry.share?.alt); add(entry.share?.preview, ''); };
      fromEntry(parent?.entry);
      refs.forEach((ref) => { if (ref.photo) add(ref.photo, ''); fromEntry(itemOf(ref.post)?.entry); });
      const pages = [...new Set([parent, ...refs.map((ref) => itemOf(ref.post))].filter((each) => each && !each.link && each.url))];
      for (const page of pages) (await photosOnPage(page.url)).forEach(({ src, alt }) => add(src, alt));
    } else {
      (await photosOnPage(selected.url)).forEach(({ src, alt }) => add(src, alt));
    }
    if (pagePhotoCache?.id === id) pagePhotoCache.photos = photos;
    if (selected?.id === id && picking) renderCover();
  }

  function largestSource(image) {
    const candidates = (image.getAttribute('srcset') || '').split(',')
      .map((part) => part.trim().split(/\s+/))
      .filter(([url, width]) => url && /^\d+w$/.test(width || ''))
      .sort((a, b) => parseInt(b[1], 10) - parseInt(a[1], 10));
    return (candidates[0]?.[0] || image.getAttribute('src') || '').split('?')[0];
  }

  function setPhoto(which, src, alt = '') {
    if (which === 'key') { cover.image = src; cover.alt = alt; }
    else if (which === 'tile') { cover.tile.image = src; cover.tile.alt = alt; }
    else { cover.share.image = src; cover.share.alt = alt; }
    coverChanged(which === 'tile' || (which === 'key' && selected.own) ? 'shared' : null);
    renderPlaces();
  }

  function setCoverField(name, value) {
    if (name === 'keyAlt') cover.alt = value;
    else if (name === 'tileAlt') cover.tile.alt = value;
    else if (name === 'shareAlt') cover.share.alt = value;
    else if (name === 'draft') cover.draft = Boolean(value);
    else if (name.startsWith('discussion.')) cover.discussion[name.slice(11)] = value;
    else if (name === 'tilePhotoWidth') {
      cover.tile.photoWidth = Number(value);
      coverPanel.querySelectorAll('[data-tile-width]').forEach((output) => { output.textContent = `${value}%`; });
      if (!coverPanel.classList.contains('expanded')) setPreviewMode('tile');
    } else if (name in cover) cover[name] = value;
    markCover();
    if (name === 'draft' || name === 'tilePhotoWidth' || name === 'repoText') refreshCropViews();
  }

  async function uploadCoverPhoto() {
    const file = coverFile.files[0];
    const which = coverFile.dataset.for || 'key';
    coverFile.value = '';
    if (!file || selected?.type !== 'post') return;
    try {
      setState('Resizing the photo…', 'busy');
      const { images } = await api('/api/source/photo', { method: 'POST', body: JSON.stringify({ name: file.name, data: await fileData(file), forPath: photoFolderOf(selected) }) });
      const largest = images[images.length - 1];
      picking = null;
      setPhoto(which, largest.src, '');
      showToast(`Made ${largest.width} px (${fileSize(largest.size)}). Describe the photo, then save.`);
      coverPanel.querySelector(`[data-cover-input="${which}Alt"]`)?.focus();
    } catch (error) {
      setState('Photo failed', 'bad');
      showToast(error.message, { stay: true });
    }
  }

  function cancelCover() {
    if (!coverDirty) { openCover(false); return; }
    cover = coverFrom(selected);
    coverDirty = false;
    resetCoverSteps();
    picking = null;
    setDirty(wysiwyg.isDirty());
    renderCover();
    renderPlaces();
    refreshCropViews();
    showToast('Cover changes thrown away.');
  }

  async function sampleEdgeColor(source) {
    if (!source) return null;
    try {
      // The load event, not decode(): decode() can wait forever in a background window.
      const image = document.createElement('img');
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        setTimeout(() => reject(new Error('The photo took too long to load.')), 5000);
        image.src = source;
      });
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

  // The crop editor's frame: the place's shape, kept to a height that fits (300 px in the panel,
  // 68% of the window when large), in the color beyond the photo.
  function frameStyle(mode, device, large) {
    const view = variantOf(mode, device);
    const ratio = placeBoxOf(mode, device).ratio || 1.5;
    return `aspect-ratio:${ratio};width:min(100%, calc(${large ? '68vh' : '300px'} * ${ratio}));background:${escapeHtml(view.cropFill === 'match' ? view.cropColor : '#ffffff')}`;
  }

  // A place's photo in its frame for one screen. The frame is what the place shows; the photo
  // runs past it dimmed. Drag the photo to place it in the frame, scroll to zoom, and choose what
  // shows beyond the photo.
  function cropControls(view, mode, device, large = false) {
    const name = `${PLACE_NAMES[mode].toLowerCase()}${FIXED_FRAMES[mode] ? '' : device === 'mobile' ? ' on phones' : ' on desktops'}`;
    const attributes = `data-mode="${mode}" data-device="${device}"`;
    return `<div class="crop-workbench${large ? ' crop-workbench-large' : ''}">
      <div class="crop-stage" data-crop-editor ${attributes} tabindex="0" aria-label="The photo for the ${escapeHtml(name)}. Drag it or use the arrow keys to place it in the frame. Scroll to zoom." title="Drag the photo to place it in the frame. Scroll to zoom.">
        <div class="crop-frame" style="${frameStyle(mode, device, large)}">
          <img src="${escapeHtml(imageFor(mode))}" alt="" draggable="false">
          <span class="crop-boundary" aria-hidden="true"></span>
        </div>
      </div>
      <div class="crop-options">
        ${large ? settingsRows(mode, device) : ''}
        ${zoomRow(mode, device)}
        ${outsideRow(view, mode, device)}
        <div class="crop-actions"><button type="button" data-crop-reset ${attributes} title="The photo in the middle of the frame">Center</button>${large ? '<span>Snaps to the middle, to Fit and to Fill</span>' : `<button type="button" data-crop-expand ${attributes}>Open large</button>`}</div>
      </div>
    </div>`;
  }

  // What shows beyond the photo where it doesn't cover the frame.
  function outsideRow(view, mode, device) {
    return `<div class="crop-row crop-outside"><span>Outside</span>${choice('cropFill', 'blank', 'Blank', view, mode, device, 'The page\'s color beyond the photo')}${choice('cropFill', 'match', 'Match', view, mode, device, 'The color of the photo\'s edge')}<label class="color-pick" title="Choose the color"><input type="color" value="${escapeHtml(view.cropColor)}" data-crop-color data-mode="${mode}" data-device="${device}"><span style="background:${escapeHtml(view.cropColor)}"></span></label><button type="button" class="eyedropper" data-eyedropper data-mode="${mode}" data-device="${device}" title="Pick the color from the screen" aria-label="Pick the color from the screen">⌾</button></div>`;
  }

  function renderCropDialog(mode, device) {
    if (!cropDialog || !cover || !imageFor(mode)) return;
    const label = mode === 'share' ? '1200 × 630' : mode === 'more' ? 'Desktop and phone' : device === 'mobile' ? 'Phone' : 'Desktop';
    cropDialog.innerHTML = `<form method="dialog" class="crop-dialog-card">
      <header><div><span>${PLACE_NAMES[mode]} · ${label}</span><strong>The photo in its frame</strong><small>Drag the photo, use the arrow keys for small moves, or scroll to zoom.</small></div><button value="close" aria-label="Close the large editor">×</button></header>
      <div class="crop-dialog-workspace">${cropControls(variantOf(mode, device), mode, device, true)}</div>
      <footer><span>Position snaps to the middle. Zoom snaps to Fit and Fill.</span><button class="button button-save" value="close">Done</button></footer>
    </form>`;
    bindCropEditors(cropDialog);
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  // A crop's focus point (0 to 100% across and down the photo) snaps to the middle.
  function snapCenter(value, threshold = 2.5) {
    return Math.abs(value - 50) <= threshold ? 50 : value;
  }

  // Zoom snaps to Fit (1) and to Fill.
  function snapZoom(value, box) {
    for (const mark of [1, fillZoom(box)]) if (Math.abs(Math.log(value / mark)) < .03) return mark;
    return Math.round(value * 1000) / 1000;
  }

  function applyCoverToFrames() {
    canvas.querySelectorAll('[data-frame]').forEach((frame) => { if (frame.contentDocument) applyCover(frame.contentDocument); });
  }

  // Every crop editor, slider and color in Studio, and every preview, as the settings are now.
  function refreshCropViews() {
    if (!cover) return;
    document.querySelectorAll('[data-crop-editor], [data-crop-view]').forEach((editor) => {
      const { mode, device } = editor.dataset;
      editor.querySelector('.crop-frame').setAttribute('style', frameStyle(mode, device, Boolean(editor.closest('.crop-workbench-large'))));
      placeCropImage(editor);
    });
    const each = (selector, apply) => document.querySelectorAll(selector).forEach((element) => apply(element, variantOf(element.dataset.mode, element.dataset.device)));
    each('[data-crop-zoom]', (range, view) => { range.value = Math.log(view.cropZoom); });
    each('[data-crop-ratio]', (range, view) => { range.value = view.frameRatio; });
    each('[data-ratio-output]', (output, view) => { output.textContent = ratioText(view.frameRatio); });
    each('[data-crop-width]', (range, view) => { range.value = view.photoWidth; });
    each('[data-width-output]', (output, view) => { output.textContent = `${Math.round(view.photoWidth)}%`; });
    each('[data-crop-color]', (input, view) => {
      input.value = view.cropColor;
      if (input.nextElementSibling) input.nextElementSibling.style.background = view.cropColor;
    });
    applyCoverToFrames();
    applyCoverToPlaces();
  }

  // The photo's box in a frame `width` × `height` px, as the site draws it (px), and how far it
  // can move across and down (negative when it's larger than the frame).
  function pieceOf(mode, device, width, height) {
    const view = variantOf(mode, device);
    const box = placeBoxOf(mode, device);
    const w = box.w * width;
    const h = box.h * height;
    return { view, box, w, h, left: ((width - w) * view.cropX) / 100, top: ((height - h) * view.cropY) / 100, slackX: width - w, slackY: height - h };
  }

  function placeCropImage(editor) {
    const frame = editor.querySelector('.crop-frame');
    const image = frame?.querySelector('img');
    if (!image || !frame.clientWidth) return;
    const piece = pieceOf(editor.dataset.mode, editor.dataset.device, frame.clientWidth, frame.clientHeight);
    Object.assign(image.style, { left: `${piece.left}px`, top: `${piece.top}px`, width: `${piece.w}px`, height: `${piece.h}px` });
  }

  // The position that moves the photo by `delta` px from where `start` put it. A photo that
  // exactly fits one way can't move that way.
  function movedFocus(start, slack, delta) {
    if (Math.abs(slack) < .5) return start;
    return Math.round(clamp(start + (delta / slack) * 100, 0, 100) * 10) / 10;
  }

  // Dragging a photo in a frame (`frame` is the frame's element) moves it in the frame. The
  // caller's `onMove` gets the settings and the two fields moved. Works in Studio's crop editors
  // and in the expanded view's places.
  function dragFocus(event, frame, mode, device, onMove) {
    const width = frame.clientWidth;
    const height = frame.clientHeight;
    if (!width || !height) return false;
    const variant = variantOf(mode, device, true);
    const piece = pieceOf(mode, device, width, height);
    const { slackX, slackY } = piece;
    const keys = ['cropX', 'cropY'];
    const start = { x: event.clientX, y: event.clientY, across: variant[keys[0]], down: variant[keys[1]] };
    const view = frame.ownerDocument;
    try { frame.setPointerCapture(event.pointerId); } catch {}
    const move = (next) => {
      variant[keys[0]] = snapCenter(movedFocus(start.across, slackX, next.clientX - start.x));
      variant[keys[1]] = snapCenter(movedFocus(start.down, slackY, next.clientY - start.y));
      onMove?.(variant, keys);
      coverChanged(mode, { controls: false });
    };
    const end = () => {
      view.removeEventListener('pointermove', move, true);
      view.removeEventListener('pointerup', end, true);
      view.removeEventListener('pointercancel', end, true);
      onMove?.(null, keys);
    };
    view.addEventListener('pointermove', move, true);
    view.addEventListener('pointerup', end, true);
    view.addEventListener('pointercancel', end, true);
    return true;
  }

  // One step is 8%.
  function zoomBy(mode, device, steps) {
    const variant = variantOf(mode, device, true);
    variant.cropZoom = snapZoom(clamp(variant.cropZoom * 1.08 ** steps, .2, 5), placeBoxOf(mode, device));
    coverChanged(mode, { controls: false });
  }

  function bindCropEditors(root) {
    root.querySelectorAll('[data-crop-editor]').forEach((editor) => {
      const { mode, device } = editor.dataset;
      const frame = editor.querySelector('.crop-frame');
      const image = frame?.querySelector('img');
      const place = () => placeCropImage(editor);
      if (image?.complete) place(); else image?.addEventListener('load', place, { once: true });
      new ResizeObserver(place).observe(frame);
      const showSnap = (variant, keys) => {
        editor.classList.toggle('snap-x', variant?.[keys[0]] === 50);
        editor.classList.toggle('snap-y', variant?.[keys[1]] === 50);
        editor.classList.toggle('dragging', Boolean(variant));
      };
      editor.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        editor.focus({ preventScroll: true });
        if (!coverPanel.classList.contains('expanded')) showPlace(mode);
        if (dragFocus(event, frame, mode, device, showSnap)) editor.classList.add('dragging');
      });
      editor.addEventListener('wheel', (event) => {
        // The link preview in the expanded view zooms only with Ctrl, so the wheel still scrolls.
        if (editor.dataset.wheel === 'ctrl' && !event.ctrlKey) return;
        // Scrolling the panel onto a photo keeps scrolling; the wheel zooms once you've stopped.
        if (!event.ctrlKey && Date.now() - lastPanelScroll < 450) return;
        event.preventDefault();
        zoomBy(mode, device, event.deltaY < 0 ? 1 : -1);
      }, { passive: false });
      // Arrow keys move the photo 1% of the frame's width (Shift: 5%).
      editor.addEventListener('keydown', (event) => {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction || !frame.clientWidth) return;
        event.preventDefault();
        const variant = variantOf(mode, device, true);
        const piece = pieceOf(mode, device, frame.clientWidth, frame.clientHeight);
        const { slackX, slackY } = piece;
        const keys = ['cropX', 'cropY'];
        const step = frame.clientWidth * (event.shiftKey ? .05 : .01);
        variant[keys[0]] = snapCenter(movedFocus(variant[keys[0]], slackX, direction[0] * step), .75);
        variant[keys[1]] = snapCenter(movedFocus(variant[keys[1]], slackY, direction[1] * step), .75);
        coverChanged(mode, { controls: false });
      });
    });
  }

  function renderFrames() {
    frameObserver.disconnect();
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

  // Studio's own controls in a preview (the tile tools). They carry data-studio-ui and are
  // never saved.
  function injectFrameStyle(document) {
    if (document.getElementById('studio-frame-style')) return;
    const style = document.createElement('style');
    style.id = 'studio-frame-style';
    style.textContent = `.tile[data-tile]{position:relative}
.subtiles{position:relative}
.studio-subtile-tools{position:absolute;top:8px;right:8px;z-index:7;display:flex;gap:4px;padding:4px;border-radius:7px;background:#111514eb;box-shadow:0 4px 14px #0005;opacity:0;transition:opacity .12s;font:600 12px/1 system-ui,sans-serif}
.subtile:hover>.studio-subtile-tools,.studio-subtile-tools:focus-within{opacity:1}
.studio-subtile-tools button{border:0;border-radius:4px;padding:6px 8px;background:#26302d;color:#e8efec;cursor:pointer;font:inherit}
.studio-subtile-tools button:hover:not(:disabled){background:#0c857d}
.studio-subtile-tools button:disabled{opacity:.35;cursor:default}
.studio-subtile-add{position:absolute;left:50%;bottom:4px;z-index:7;transform:translateX(-50%);opacity:0;transition:opacity .12s}
.tile:hover .studio-subtile-add,.studio-subtile-add:focus-within{opacity:1}
.studio-subtile-add select{border:1px solid #0c857d;border-radius:6px;padding:6px 10px;background:#111514;color:#e8efec;font:600 12px system-ui,sans-serif;cursor:pointer}
.studio-tile-tools{position:absolute;top:10px;right:10px;z-index:6;display:flex;gap:4px;padding:4px;border-radius:7px;background:#111514eb;box-shadow:0 4px 14px #0005;opacity:0;transition:opacity .12s;font:600 12px/1 system-ui,sans-serif}
.tile:hover>.studio-tile-tools,.studio-tile-tools:focus-within,.studio-dragging>.studio-tile-tools{opacity:1}
.studio-tile-tools button{border:0;border-radius:4px;padding:7px 9px;background:#26302d;color:#e8efec;cursor:pointer;font:inherit}
.studio-tile-tools button:hover:not(:disabled){background:#0c857d}
.studio-tile-tools button:disabled{opacity:.35;cursor:default}
.studio-tile-tools [data-tile-drag]{cursor:grab;touch-action:none}
.studio-dragging{position:relative;z-index:5;outline:3px solid #0c857d;outline-offset:4px;box-shadow:0 18px 40px #0006!important}
.studio-dragging,.studio-dragging [data-tile-drag]{cursor:grabbing!important}
[data-tile-list]{position:relative}
.studio-tile-split{position:absolute;top:0;bottom:0;left:var(--tile-photo,50%);z-index:6;width:16px;margin-left:-8px;cursor:col-resize;opacity:0;transition:opacity .12s;touch-action:none}
.studio-tile-split::after{position:absolute;top:0;bottom:0;left:7px;width:2px;background:#0c857d;content:''}
.tile:hover>.studio-tile-split,.studio-tile-split.dragging{opacity:1}
@media (max-width:899px){.studio-tile-split{display:none}}
.studio-add-zone{position:absolute;top:0;right:0;left:0;z-index:6;display:grid;place-items:center}
.studio-new-tile{border:0;border-radius:999px;padding:6px 14px;background:#0c857d;color:#fff;box-shadow:0 4px 14px #0004;cursor:pointer;font:600 12px/1 system-ui,sans-serif;opacity:0;transition:opacity .12s}
.studio-add-zone:hover .studio-new-tile,.studio-new-tile:focus-visible{opacity:1}`;
    document.head.append(style);
  }

  function prepareFrame(frame) {
    const document = frame.contentDocument;
    if (!document) return;
    const view = viewDefinitions[frame.dataset.frame];
    document.documentElement.dataset.theme = view.theme;
    injectFrameStyle(document);
    applyCover(document);
    if (!editing) setEnabled(editButton, wysiwyg.editableCount(document) > 0, 'Nothing on this page can be written on the page. Use Inspect to edit its code.');
    document.addEventListener('selectionchange', () => scheduleCount(frame));
    document.addEventListener('input', () => scheduleCount(frame));
    document.addEventListener('keydown', (event) => {
      if (saveShortcut(event)) return;
      if (event.key === 'Escape' && focusMode) setFocus(false);
    });
    document.addEventListener('pointerdown', closeMenu);
    scheduleCount(frame);
    // Outside edit mode, a link to a page Studio edits opens that page here.
    document.querySelectorAll('a').forEach((link) => link.addEventListener('click', (event) => {
      if (editing) { event.preventDefault(); return; }
      const url = new URL(link.href, window.location.origin);
      if (url.origin !== window.location.origin) return;
      const match = items.find((item) => item.url === url.pathname);
      if (match) { event.preventDefault(); selectItem(match); }
    }));
    addTileTools(frame);
    if (editing) wysiwyg.enable(frame);
    bindInspector(frame);
    const keptView = Boolean(pendingView?.[frame.dataset.frame]);
    restoreFrameView(frame);
    if (!keptView && selected?.type === 'post' && previewMode === 'tile') keepTileInView(frame);
  }

  // Photos above the tile load after the jump to it and push it down: jump again whenever the
  // page's height changes, for a few seconds or until the page is scrolled by hand.
  function keepTileInView(frame) {
    const document = frame.contentDocument;
    const tile = document.querySelector(`.tile[data-tile="${selected.id.replace(/["\\]/g, '')}"]`);
    if (!tile) return;
    let stopped = false;
    const jump = () => { if (!stopped && tile.isConnected) tile.scrollIntoView({ block: 'start' }); };
    const observer = new frame.contentWindow.ResizeObserver(jump);
    observer.observe(document.body);
    const stop = () => { stopped = true; observer.disconnect(); };
    ['wheel', 'pointerdown', 'keydown', 'touchstart'].forEach((type) => document.addEventListener(type, stop, { once: true, passive: true }));
    setTimeout(stop, 6000);
    jump();
  }

  // Shows the Cover panel's unsaved settings in a page: classes on the cover, tile or More card,
  // and the photo through a style rule, so nothing the on-page editor saves is changed.
  function applyCover(document) {
    document.querySelectorAll('[data-studio-cover]').forEach((element) => element.remove());
    const rules = [];
    if (cover && selected?.type === 'post') {
      const slug = cssValue(selected.id);
      const pageSelector = `.article-page[id="${slug}"] > .cover`;
      const page = document.querySelector(pageSelector);
      if (page) {
        setCoverClasses(page, cover.image, { desktop: viewOf('dedicated', 'desktop'), mobile: viewOf('dedicated', 'mobile') }, true);
        showPhoto(page, pageSelector, cover.image, rules);
      }
      const tileSelector = `.tile[data-tile="${slug}"]`;
      const tile = document.querySelector(tileSelector);
      [page, tile].forEach((place) => place?.querySelectorAll('.repo-button .repo-text').forEach((text) => {
        if (!text.matches(':focus')) text.textContent = cover.repoText || 'View on GitHub';
      }));
      if (tile) {
        setCoverClasses(tile, tileImage(), { desktop: viewOf('shared', 'desktop'), mobile: viewOf('shared', 'mobile') });
        showPhoto(tile, tileSelector, tileImage(), rules);
        tile.classList.toggle('is-draft', cover.draft);
        tile.style.setProperty('--tile-photo', `${cover.tile.photoWidth}%`);
        showSubtiles(tile, tileSelector, rules);
      }
      applyMore(document, rules);
    }
    let style = document.getElementById('studio-cover-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'studio-cover-style';
      document.head.append(style);
    }
    style.textContent = rules.join('\n');
  }

  // The classes and style variables the site's templates give a cover (`page`) or a tile.
  function setCoverClasses(element, src, views, page = false) {
    Array.from(element.classList).forEach((name) => {
      if (/^(title|crop|fill|layout)-(desktop|mobile)/.test(name) || name === 'has-photo' || name === 'text-only') element.classList.remove(name);
    });
    ['desktop', 'mobile'].forEach((device) => ['ratio', 'w', 'h', 'x', 'y', 'px', 'py', 'color', 'zoom'].forEach((part) => element.style.removeProperty(`--crop-${device}-${part}`)));
    if (page) element.style.removeProperty('--cover-photo');
    if (!src) { element.classList.add('text-only'); return; }
    element.classList.add('has-photo');
    const natural = naturalOf(src);
    if (page) {
      element.classList.add(`layout-desktop-${views.desktop.layout}`);
      element.style.setProperty('--cover-photo', `${views.desktop.photoWidth}%`);
    }
    ['desktop', 'mobile'].forEach((device) => {
      const view = views[device];
      const box = boxOf(view, natural);
      const name = `--crop-${device}`;
      element.classList.add(`title-${device}-${effectivePlacement(view)}`);
      if (box.ratio) element.style.setProperty(`${name}-ratio`, String(box.ratio));
      if (!box.crop) return;
      element.classList.add(`crop-${device}`);
      if (view.cropFill === 'match') element.classList.add(`fill-${device}-match`);
      cropVariables(view, box).forEach(([part, value]) => element.style.setProperty(`${name}-${part}`, value));
    });
  }

  const cropVariables = (view, box) => [['w', `${Math.round(box.w * 1e6) / 1e4}%`], ['h', `${Math.round(box.h * 1e6) / 1e4}%`], ['x', String(view.cropX / 100)], ['y', String(view.cropY / 100)], ['color', view.cropColor]];

  function showPhoto(container, selector, src, rules) {
    const visual = container.querySelector('.showcase-visual');
    if (!src) {
      if (visual) rules.push(`${selector} .showcase-visual{display:none!important}`);
      return;
    }
    if (visual) {
      if (visual.querySelector('.showcase-photo')?.getAttribute('src') !== src) rules.push(`${selector} .showcase-photo{content:url("${cssValue(src)}")}`);
      return;
    }
    // The built page has no photo here yet: a stand-in until the change is saved.
    const outside = container.querySelector('.heading-outside');
    const made = container.ownerDocument.createElement('div');
    made.className = 'showcase-visual';
    made.dataset.studioCover = '';
    made.contentEditable = 'false';
    made.innerHTML = `<div class="showcase-frame"><img class="showcase-photo" src="${escapeHtml(src)}" alt=""></div><div class="showcase-heading heading-overlay"></div>`;
    const meta = outside?.querySelector('.post-meta')?.cloneNode(true);
    if (meta) {
      [meta, ...meta.querySelectorAll('*')].forEach((element) => Array.from(element.attributes).forEach(({ name }) => {
        if (name === 'contenteditable' || name.startsWith('data-studio')) element.removeAttribute(name);
      }));
      made.lastElementChild.append(meta);
    }
    const title = container.ownerDocument.createElement('h2');
    title.className = 'showcase-title';
    title.textContent = outside?.querySelector('.showcase-title')?.textContent.trim() || '';
    made.lastElementChild.append(title);
    (container.matches('.tile') ? container.querySelector('.tile-link') || container : container).prepend(made);
  }

  // A More card: its photo in the 16:10 box.
  function applyMore(document, rules) {
    const selector = `.more-item[href="${cssValue(selected.url)}"]`;
    const card = document.querySelector(selector);
    if (!card) return;
    const src = moreImage();
    const view = viewOf('more', 'desktop');
    const box = boxOf(view, naturalOf(src), FIXED_FRAMES.more);
    card.classList.remove('more-crop', 'more-match');
    ['w', 'h', 'x', 'y', 'px', 'py', 'color'].forEach((part) => card.style.removeProperty(`--more-${part}`));
    if (box.crop) {
      card.classList.add('more-crop');
      if (view.cropFill === 'match') card.classList.add('more-match');
      cropVariables(view, box).forEach(([part, value]) => card.style.setProperty(`--more-${part}`, value));
    }
    const photoBox = card.querySelector('.more-photo');
    const image = photoBox?.querySelector('img');
    if (!src) { if (image) rules.push(`${selector} .more-photo img{display:none!important}`); return; }
    if (image) { if (image.getAttribute('src') !== src) rules.push(`${selector} .more-photo img{content:url("${cssValue(src)}")}`); return; }
    if (!photoBox) return;
    const made = document.createElement('img');
    made.src = src;
    made.alt = '';
    made.dataset.studioCover = '';
    photoBox.append(made);
  }

  // ---- The expanded Cover panel: every place the photo shows, live, on desktop and phone at
  // once, each with its settings above it. Each place is the real markup from the built page
  // in a small frame with the site's stylesheet, so what shows is what the site shows. Drag a
  // photo to place it in its frame, Ctrl and scroll over it to zoom, and drag the bottom edge of
  // a free frame to change its shape.
  const placesElement = document.querySelector('[data-cover-places]');
  const expandButton = document.querySelector('[data-cover-expand]');
  const PLACE_SELECTORS = { dedicated: '.article-page > .cover', shared: '.tile', more: '.more-item' };
  // Each place's frame is a real screen (the previews' 1440 × 900 and 390 × 844), so sizes set in
  // % of the window's height come out as they will.
  const DEVICE_WIDTHS = { desktop: 1440, mobile: 390 };
  const DEVICE_HEIGHTS = { desktop: 900, mobile: 844 };
  let placesTheme = 'dark';
  try { placesTheme = localStorage.getItem('studio-places-theme') === 'light' ? 'light' : 'dark'; } catch {}
  let placeViews = [];
  let placesToken = 0;

  function setExpanded(on, remember = true) {
    coverPanel.classList.toggle('expanded', on);
    placesElement.hidden = !on;
    expandButton.setAttribute('aria-pressed', String(on));
    expandButton.textContent = on ? 'Side panel' : 'Expand';
    expandButton.title = on ? 'Back to the side panel' : 'Show every place the photo appears, live, with its settings on each';
    if (remember) { try { localStorage.setItem('studio-cover-expanded', on ? '1' : '0'); } catch {} }
    renderCover();
    if (on) renderPlaces();
    else { placesElement.innerHTML = ''; placeViews = []; }
  }

  // The built markup of each place: the top of the page, the tile, and the More card (from the
  // About page, whose More can show any listed page).
  async function placeFragments() {
    const fetchPage = async (url) => new DOMParser().parseFromString(await (await fetch(`${url}?studio-preview=places-${Date.now()}`)).text(), 'text/html');
    const slug = cssValue(selected.id);
    const list = tileListOf(selected);
    const result = {};
    if (!selected.own && !selected.link) {
      const top = (await fetchPage(selected.url)).querySelector(`.article-page[id="${slug}"] > .cover`);
      if (top) result.dedicated = `<article class="article-page" id="${escapeHtml(selected.id)}">${top.outerHTML}</article>`;
    }
    if (list) {
      const tile = (await fetchPage(listUrl(list))).querySelector(`.tile[data-tile="${slug}"]`);
      if (tile) result.shared = `<section class="tile-stream" data-tile-list="${list}">${tile.outerHTML}</section>`;
    }
    const card = (await fetchPage('/about/')).querySelector(`.more-item[href="${cssValue(selected.url)}"]`);
    if (card) {
      card.removeAttribute('hidden');
      result.more = `<section class="more shell" data-more><div class="more-grid">${card.outerHTML}</div></section>`;
    }
    return result;
  }

  async function renderPlaces() {
    if (!coverPanel.classList.contains('expanded') || selected?.type !== 'post') return;
    const token = ++placesToken;
    placeViews = [];
    const list = tileListOf(selected);
    const listName = list === 'projects' ? 'Projects' : 'Articles';
    const themeButton = (theme, label) => `<button type="button" data-places-theme="${theme}" aria-pressed="${placesTheme === theme}">${label}</button>`;
    const item = selected.link;
    const options = (mode) => `<div class="place-options" data-place-options="${mode}" hidden></div>`;
    const row = (mode, title, extra = '') => `<section class="place-row" data-place-row="${mode}"><h3>${title}${extra}</h3>${options(mode)}<div class="place-grid">${['desktop', 'mobile'].map((device) => `<div class="place-cell" data-place-cell="${mode}-${device}"><div class="place-tools" data-place-tools="${mode}-${device}"></div><div class="place-view" data-place-view="${mode}-${device}"><p class="cover-note">Loading…</p></div></div>`).join('')}</div></section>`;
    const tileSwitch = `<span class="place-switch"><button type="button" data-tile-own="0" aria-pressed="${!cover.tile.separate}">Same as the page</button><button type="button" data-tile-own="1" aria-pressed="${cover.tile.separate}">Its own settings</button></span>`;
    placesElement.innerHTML = `<div class="places-bar"><span class="place-switch">${themeButton('dark', 'Dark')}${themeButton('light', 'Light')}</span><span>Everything here is live. Drag a photo to place it in its frame; Ctrl and scroll over it to zoom. Drag a free frame's bottom edge to change its shape.</span></div>
      ${selected.own || item ? '' : row('dedicated', 'Top of the page')}
      ${list ? row('shared', `Tile on the ${listName} page`, selected.own ? '' : tileSwitch) : ''}
      ${list ? row('more', 'More', '<small>Its card at the bottom of other pages. One setting for desktop and phone.</small>') : ''}
      ${selected.own ? '' : `<section class="place-row" data-place-row="share"><h3>${item ? 'Photo on its tile' : 'Link preview'}<small data-share-note>${escapeHtml(shareNote())}</small></h3>${options('share')}<div class="place-cell"><div class="place-tools" data-place-tools="share-desktop"></div><div class="link-card" data-link-card></div></div></section>`}
      <div class="place-sections" data-place-sections></div>`;
    renderPlaceTools();
    renderLinkCard();
    fillPlaceOptions();
    let fragments;
    try { fragments = await placeFragments(); } catch (error) { if (token === placesToken) showToast(error.message, { stay: true }); return; }
    if (token !== placesToken) return;
    ['dedicated', 'shared', 'more'].forEach((mode) => ['desktop', 'mobile'].forEach((device) => {
      const holder = placesElement.querySelector(`[data-place-view="${mode}-${device}"]`);
      if (!holder) return;
      if (!fragments[mode]) {
        holder.innerHTML = `<p class="cover-note">${mode === 'more' ? (cover.draft ? 'Drafts aren\'t in More.' : 'Not in More.') : 'Not built yet. Save first.'}</p>`;
        return;
      }
      holder.innerHTML = '';
      const frame = document.createElement('iframe');
      frame.className = 'place-frame';
      frame.tabIndex = -1;
      frame.title = `${PLACE_NAMES[mode]}, ${device === 'mobile' ? 'phone' : 'desktop'}`;
      frame.style.width = `${DEVICE_WIDTHS[device]}px`;
      frame.srcdoc = `<!doctype html><html lang="en" data-theme="${placesTheme}"><head><meta charset="utf-8"><link rel="stylesheet" href="/assets/css/site.css?studio=${Date.now()}"><style>html,body{overflow:hidden}main{padding:24px 0}.showcase-frame,.more-photo{touch-action:none}.studio-grab{cursor:grab}.studio-grab:active{cursor:grabbing}.studio-shape{position:absolute;right:0;bottom:-5px;left:0;z-index:7;height:10px;cursor:ns-resize}.studio-shape::after{position:absolute;top:4px;left:50%;width:46px;height:3px;margin-left:-23px;border-radius:2px;background:#0c857d;box-shadow:0 0 0 1px #fff8;content:''}</style></head><body><main>${fragments[mode]}</main></body></html>`;
      holder.append(frame);
      const view = { mode, device, frame, holder };
      placeViews.push(view);
      frame.addEventListener('load', () => preparePlace(view));
    }));
  }

  // The settings above each place.
  function renderPlaceTools() {
    if (!coverPanel.classList.contains('expanded') || !cover) return;
    placesElement.querySelectorAll('[data-place-tools]').forEach((tools) => {
      const [mode, device] = tools.dataset.placeTools.split('-');
      const variant = variantOf(mode, device);
      const label = mode === 'share' ? '1200 × 630' : device === 'mobile' ? 'Phone' : 'Desktop';
      const sameAsPage = mode === 'shared' && !cover.tile.separate && !selected.own;
      if (!imageFor(mode)) { tools.innerHTML = `<strong>${label}</strong><span class="cover-note">No photo.</span>`; return; }
      // More's setting is one for both screens: its controls are over the desktop card.
      const controls = mode === 'more' && device === 'mobile' ? '<span class="cover-note">As on desktop</span>'
        : `${settingsRows(mode, device)}${zoomRow(mode, device)}${outsideRow(variant, mode, device)}`;
      tools.innerHTML = `<strong>${label}${sameAsPage ? '<small>Same as the page</small>' : ''}</strong>${controls}`;
    });
    placesElement.querySelectorAll('[data-tile-own]').forEach((button) => button.setAttribute('aria-pressed', String((button.dataset.tileOwn === '1') === cover.tile.separate)));
  }

  // Which photo the link preview uses, and its size.
  function shareNote() {
    const which = cover.share.image ? 'Its own photo' : cover.image ? 'The key photo' : cover.tile.image ? 'The tile photo' : 'The site\'s default image';
    return `${which}, at 1200 × 630 as LinkedIn, X and chat apps show it.`;
  }

  // The link preview as LinkedIn shows it; its photo is a crop editor (no dimmed edges).
  function renderLinkCard() {
    const card = placesElement.querySelector('[data-link-card]');
    if (!card || !cover) return;
    const image = shareImage();
    const note = placesElement.querySelector('[data-share-note]');
    if (note) note.textContent = selected.link ? '1200 × 630, on its subtiles and on the home page.' : shareNote();
    card.innerHTML = `${image ? `<div class="crop-stage link-card-photo" data-crop-editor data-mode="share" data-device="desktop" data-wheel="ctrl" tabindex="0" title="Drag the photo to place it. Ctrl and scroll to zoom."><div class="crop-frame" style="${frameStyle('share', 'desktop', false)}"><img src="${escapeHtml(image)}" alt="" draggable="false"></div></div>` : '<span class="link-card-photo empty">The site\'s default image</span>'}<span class="link-card-text"><small>anasmalas.com</small><strong>${escapeHtml(selected.title)}</strong></span>`;
    bindCropEditors(card);
  }

  function applyCoverToPlaces() {
    placeViews.forEach((view) => {
      const document = view.frame.contentDocument;
      if (!document?.body) return;
      applyCover(document);
      markPlace(view);
      aimPlace(view);
    });
  }

  // The place's frame (the photo's box) and its photo.
  function placePhoto(view) {
    const target = view.frame.contentDocument?.querySelector(PLACE_SELECTORS[view.mode]);
    const box = view.mode === 'more' ? target?.querySelector('.more-photo') : target?.querySelector('.showcase-frame');
    const image = box?.querySelector(view.mode === 'more' ? 'img' : '.showcase-photo');
    return { target, box, image };
  }

  function markPlace(view) {
    const { box, image } = placePhoto(view);
    const document = view.frame.contentDocument;
    document.querySelectorAll('.studio-grab').forEach((element) => element.classList.remove('studio-grab'));
    document.querySelectorAll('.studio-shape').forEach((element) => element.remove());
    if (!box || !image) return;
    box.classList.add('studio-grab');
    if (!FIXED_FRAMES[view.mode] && variantOf(view.mode, view.device).frameAspect === 'free') {
      const shape = document.createElement('span');
      shape.className = 'studio-shape';
      shape.title = 'Drag to change the frame\'s shape';
      box.append(shape);
    }
  }

  // Shows just the place, with a little of the page around it: its frame is scaled to fit the
  // cell's width and at most 42% of the window's height, centered, so several places show at once.
  function aimPlace(view) {
    const { target } = placePhoto(view);
    if (!target || !view.holder.clientWidth) return;
    const box = target.getBoundingClientRect();
    const margin = 14;
    const width = box.width + margin * 2;
    const height = box.height + margin * 2;
    const scale = Math.min(1, view.holder.clientWidth / width, Math.max(240, window.innerHeight * .42) / height);
    const left = Math.max(0, (view.holder.clientWidth - width * scale) / 2);
    view.holder.style.height = `${Math.ceil(height * scale)}px`;
    view.frame.style.height = `${Math.max(DEVICE_HEIGHTS[view.device], Math.ceil(box.bottom + margin + 40))}px`;
    view.frame.style.transform = `translate(${left - (box.left - margin) * scale}px, ${-(box.top - margin) * scale}px) scale(${scale})`;
  }

  function preparePlace(view) {
    const document = view.frame.contentDocument;
    if (!document?.body) return;
    view.frame.style.height = `${DEVICE_HEIGHTS[view.device]}px`;
    applyCover(document);
    markPlace(view);
    aimPlace(view);
    const { target } = placePhoto(view);
    if (target) new view.frame.contentWindow.ResizeObserver(() => aimPlace(view)).observe(target);
    new ResizeObserver(() => aimPlace(view)).observe(view.holder);
    document.addEventListener('click', (event) => { if (event.target.closest('a, button')) event.preventDefault(); }, true);
    document.addEventListener('keydown', undoShortcut);
    document.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const { box, image } = placePhoto(view);
      if (!box?.contains(event.target) || !image) return;
      event.preventDefault();
      const mode = view.mode;
      const device = deviceKey(mode, view.device);
      // A free frame's bottom edge: its shape.
      if (event.target.closest('.studio-shape')) {
        const variant = variantOf(mode, device, true);
        const start = { y: event.clientY, height: box.clientHeight, width: box.clientWidth };
        const move = (next) => {
          variant.frameRatio = Math.round(clamp(start.width / Math.max(20, start.height + next.clientY - start.y), .4, 2.5) * 100) / 100;
          coverChanged(mode, { controls: false });
        };
        const end = () => {
          document.removeEventListener('pointermove', move, true);
          document.removeEventListener('pointerup', end, true);
        };
        document.addEventListener('pointermove', move, true);
        document.addEventListener('pointerup', end, true);
        return;
      }
      if (!placeBoxOf(mode, device).crop) showToast('The whole photo fills its frame. Zoom in (Ctrl and scroll), or choose a frame, to crop it.');
      dragFocus(event, box, mode, device);
    }, true);
    // The wheel scrolls the places; with Ctrl (or a trackpad pinch) over a photo, it zooms.
    document.addEventListener('wheel', (event) => {
      event.preventDefault();
      const { box, image } = placePhoto(view);
      if (event.ctrlKey && image && box?.contains(event.target)) {
        zoomBy(view.mode, deviceKey(view.mode, view.device), event.deltaY < 0 ? 1 : -1);
        return;
      }
      const line = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? placesElement.clientHeight : 1;
      placesElement.scrollBy(0, event.deltaY * line);
    }, { passive: false });
  }

  // ---- Tiles on the Articles and Projects pages: drag one (or ↑ ↓) to move it, open its
  // page or its Cover, or make a new article or project. A move saves the order at once.
  function addTileTools(frame) {
    const document = frame.contentDocument;
    const stream = document.querySelector('[data-tile-list]');
    if (!stream) return;
    const list = stream.dataset.tileList;
    const tiles = () => Array.from(stream.querySelectorAll(':scope > .tile[data-tile]'));
    tiles().forEach((tile, index, all) => {
      const tools = document.createElement('div');
      tools.className = 'studio-tile-tools';
      tools.dataset.studioUi = '';
      tools.contentEditable = 'false';
      tools.innerHTML = `<button type="button" data-tile-drag title="Drag to move this tile">⠿ Move</button><button type="button" data-tile-move="up" title="Move up"${index === 0 ? ' disabled' : ''}>↑</button><button type="button" data-tile-move="down" title="Move down"${index === all.length - 1 ? ' disabled' : ''}>↓</button><button type="button" data-tile-cover title="Key photo, where the title goes, the tile, the link preview and the details">Cover</button><button type="button" data-tile-open title="Open this page">Open</button>`;
      tile.append(tools);
      if (list === 'projects') addSubtileTools(document, tile);
      if (tile.classList.contains('has-photo')) {
        const split = document.createElement('div');
        split.className = 'studio-tile-split';
        split.dataset.studioUi = '';
        split.contentEditable = 'false';
        split.title = 'Drag to make the photo wider or narrower. It saves straight away.';
        (tile.querySelector('.tile-main') || tile).append(split);
      }
    });
    // In the space above the first tile, showing only while the mouse is there, so the page
    // looks as it does live.
    const add = document.createElement('div');
    add.className = 'studio-add-zone';
    add.dataset.studioUi = '';
    add.contentEditable = 'false';
    add.style.height = `${Math.max(24, parseFloat(document.defaultView.getComputedStyle(stream).paddingTop) || 0)}px`;
    add.innerHTML = `<button type="button" class="studio-new-tile">${list === 'projects' ? '+ New project' : '+ New article'}</button>`;
    stream.prepend(add);
    const swallow = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };

    document.addEventListener('click', (event) => {
      const button = event.target.closest?.('[data-studio-ui] button, button[data-studio-ui]');
      if (!button || inspecting) return;
      swallow(event);
      if (button.disabled) return;
      if (button.matches('.studio-new-tile')) { newPost(list); return; }
      if (button.dataset.subtileTool) {
        subtileAction(button.closest('.tile')?.dataset.tile, button.dataset.subtileTool, Number(button.closest('.subtile')?.dataset.subtileIndex));
        return;
      }
      const slug = button.closest('.tile')?.dataset.tile;
      const item = items.find((each) => each.type === 'post' && each.id === slug);
      if (button.dataset.tileMove) moveTile(list, slug, button.dataset.tileMove);
      else if (button.hasAttribute('data-tile-open')) selectItem(item, { previewMode: 'page' });
      else if (button.hasAttribute('data-tile-cover')) {
        selectItem(item, { previewMode: 'tile' });
        if (selected === item) openCover(true);
      }
    }, true);
    // "+ Subtile…" on a tile: any article, project or subtile item, or a new link.
    document.addEventListener('change', (event) => {
      const select = event.target.closest?.('[data-subtile-add]');
      if (!select) return;
      const value = select.value;
      select.value = '';
      const parent = select.closest('.tile')?.dataset.tile;
      if (value === 'link') {
        const url = window.prompt('The new subtile goes to this link (https://…)', '');
        if (url?.trim()) subtileAction(parent, 'newLink', -1, url.trim());
      } else if (value) subtileAction(parent, 'add', -1, value);
    }, true);
    // The editor shouldn't take a press on the tools as a click on the page.
    ['mousedown', 'mouseup'].forEach((type) => document.addEventListener(type, (event) => {
      if (event.target.closest?.('[data-studio-ui]') && !inspecting) event.stopImmediatePropagation();
    }, true));

    // The line between a tile's photo and its text: drag it to change the photo's share. It
    // snaps to a third, a half and two thirds, and saves when let go.
    document.addEventListener('pointerdown', (event) => {
      const split = event.target.closest?.('.studio-tile-split');
      if (!split || event.button !== 0 || inspecting) return;
      swallow(event);
      if (dirty) { showToast('Save or revert your changes first. Changing the photo width saves straight away.'); return; }
      const tile = split.closest('.tile');
      const slug = tile.dataset.tile;
      const before = parseFloat(tile.style.getPropertyValue('--tile-photo')) || 50;
      let width = before;
      split.classList.add('dragging');
      try { split.setPointerCapture(event.pointerId); } catch {}
      const move = (moveEvent) => {
        const box = tile.getBoundingClientRect();
        width = clamp(((moveEvent.clientX - box.left) / box.width) * 100, 25, 75);
        const snap = [100 / 3, 50, 200 / 3].find((mark) => Math.abs(width - mark) < 1.5);
        width = Math.round((snap ?? width) * 10) / 10;
        canvas.querySelectorAll('[data-frame]').forEach((frame) => frame.contentDocument?.querySelector(`.tile[data-tile="${slug}"]`)?.style.setProperty('--tile-photo', `${width}%`));
        setState(`Photo width ${Math.round(width)}%`, 'busy');
      };
      const end = () => {
        document.removeEventListener('pointermove', move, true);
        document.removeEventListener('pointerup', end, true);
        document.removeEventListener('pointercancel', end, true);
        split.classList.remove('dragging');
        if (width !== before) saveTileWidth(slug, width);
        else setDirty(false);
      };
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', end, true);
      document.addEventListener('pointercancel', end, true);
    }, true);

    document.addEventListener('pointerdown', (event) => {
      const handle = event.target.closest?.('[data-tile-drag]');
      if (!handle || event.button !== 0 || inspecting) return;
      swallow(event);
      if (dirty) { showToast('Save or revert your changes first. Moving a tile saves the new order straight away.'); return; }
      const tile = handle.closest('.tile');
      const before = tiles().map((each) => each.dataset.tile).join(' ');
      const win = document.defaultView;
      tile.classList.add('studio-dragging');
      try { handle.setPointerCapture(event.pointerId); } catch {}
      const move = (moveEvent) => {
        const y = moveEvent.clientY;
        if (y < 60) win.scrollBy(0, -16);
        else if (y > win.innerHeight - 60) win.scrollBy(0, 16);
        // Before the first tile whose middle is below the pointer; otherwise last.
        const target = tiles().filter((each) => each !== tile).find((each) => {
          const box = each.getBoundingClientRect();
          return y < box.top + box.height / 2;
        });
        if (target) { if (tile.nextElementSibling !== target) stream.insertBefore(tile, target); }
        else if (stream.lastElementChild !== tile) stream.append(tile);
      };
      const end = () => {
        document.removeEventListener('pointermove', move, true);
        document.removeEventListener('pointerup', end, true);
        document.removeEventListener('pointercancel', end, true);
        tile.classList.remove('studio-dragging');
        const after = tiles().map((each) => each.dataset.tile);
        if (after.join(' ') !== before) saveOrder(list, after);
      };
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerup', end, true);
      document.addEventListener('pointercancel', end, true);
    }, true);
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

  // Edit mode reloads the previews with the page's scripts off (see previewUrl), then makes
  // every writable part of the page editable.
  function toggleEditing() {
    if (editing && wysiwyg.isDirty()) {
      // Stopping keeps the unsaved writing as a draft; it comes back with Edit.
      const kept = writeDraft();
      if (!kept && !window.confirm('Stop editing and throw away your unsaved changes?')) return;
      if (kept) showToast('Draft kept. Click Edit to continue it, or Revert to throw it away.');
    }
    editing = !editing;
    if (editing && inspecting) setInspect(false);
    if (!editing) wysiwyg.reset();
    else {
      const stored = readDraft();
      if (stored?.page) wysiwyg.useDraft(stored.page);
    }
    editButton.textContent = editing ? 'Stop editing' : 'Edit';
    formatbar.hidden = !editing;
    contextBar.hidden = !editing;
    renderContext({ kind: 'none' });
    photoPop.hidden = true;
    setDirty(false);
    rememberFrameViews();
    renderFrames();
  }

  // The bar under the toolbar: what's selected on the page, and what can be done with it.
  function renderContext(info) {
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
    const page = editing && info.kind === 'region';
    const data = editing && info.kind === 'data';
    const why = data ? 'Plain text here: it saves to a data file' : 'Click in the page text first';
    formatbar.querySelectorAll('[data-command], [data-block], [data-link]').forEach((button) => setEnabled(button, page, why));
    setEnabled(formatbar.querySelector('[data-inline-image]'), page, 'Click where the photo goes first');
    setEnabled(formatbar.querySelector('[data-key-chip]'), page && info.bcv2, page ? 'Only on the BCv2 guide' : 'Click in the BCv2 guide text first');
    const add = formatbar.querySelector('[data-add-block]');
    setEnabled(add, page, 'Click a part of the page first');
    add.options[0].textContent = page && info.addAfter ? `Add after ${info.addAfter}${info.addAfter.endsWith('…') ? '' : '…'}` : 'Add…';
    add.querySelector('option[value="section"]').disabled = !(page && info.bcv2Any);
  }

  function runCommand(command, value) {
    if (!wysiwyg.hasSelection()) { showToast('Click inside the text first.'); return; }
    // The on-page editor sees the change through the page's input event. Each button is one
    // step for undo.
    const page = wysiwyg.restoreSelection();
    if (page) wysiwyg.step(() => page.execCommand(command, false, value));
  }

  async function fileData(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  // The Cover settings that changed, so a summary or title edited on the page isn't overwritten.
  async function saveCoverMeta() {
    const saved = coverFrom(selected);
    const meta = {};
    Object.keys(cover).forEach((key) => { if (JSON.stringify(cover[key]) !== JSON.stringify(saved[key])) meta[key] = cover[key]; });
    if (Object.keys(meta).length) await api('/api/post/meta', { method: 'POST', body: JSON.stringify({ id: selected.id, meta }) });
  }

  // After the site is read again: the selected page as it is now.
  function reselect() {
    selected = items.find((item) => item.id === selected?.id) || items.find((item) => item.id === 'articles') || items[0];
    if (selected.type !== 'post') previewMode = 'page';
    if (!coverDirty) { cover = selected.type === 'post' ? coverFrom(selected) : null; resetCoverSteps(); }
    showSelected();
    if (!coverPanel.hidden && cover) { renderCover(); renderPlaces(); }
  }

  // Saves on-page edits (into templates and data files) and Cover settings (into posts.json).
  // Edit mode stays on. One save runs at a time; what's typed or set while it runs stays
  // unsaved and is kept (the on-page editor puts it back into the rebuilt page).
  async function save() {
    if (saving) return;
    saving = true;
    let failed = null;
    try {
      setState('Saving…', 'busy');
      saveButton.disabled = true;
      coverSave.disabled = true;
      const skipped = wysiwyg.isDirty() ? await wysiwyg.save() : [];
      let coverSent = null;
      if (coverDirty && selected?.type === 'post') { coverSent = JSON.stringify(cover); await saveCoverMeta(); }
      clearDraft();
      coverDirty = coverSent !== null && JSON.stringify(cover) !== coverSent;
      pagePhotoCache = null;
      setDirty(false);
      const clip = (text) => (text.length > 70 ? `${text.slice(0, 70)}…` : text);
      const kept = wysiwyg.hasLate() || coverDirty ? ' What you changed while it saved is kept, unsaved.' : '';
      showToast(skipped.length
        ? `Saved, except ${skipped.map((each) => `"${clip(each.new)}"`).join(', ')}: ${skipped.length > 1 ? 'that text was' : 'it replaced text that was'} changed elsewhere after the page loaded. Type it again.${kept}`
        : `Saved.${kept}`, { stay: skipped.length > 0 });
      refreshChangeCount();
      await refreshSite(false);
      reselect();
      rememberFrameViews();
      renderFrames();
    } catch (error) {
      failed = error;
    }
    saving = false;
    setDirty(wysiwyg.isDirty());
    if (failed) {
      setState('Save failed', 'bad');
      showToast(failed.message, { stay: true });
    }
  }

  async function saveOrder(list, order) {
    try {
      setState('Moving the tile and rebuilding…', 'busy');
      await api('/api/post/order', { method: 'POST', body: JSON.stringify({ list, order }) });
      await refreshSite(false);
      reselect();
      setState('Order saved locally', 'good');
      refreshChangeCount();
    } catch (error) {
      setState('Move failed', 'bad');
      showToast(error.message, { stay: true });
    }
    rememberFrameViews();
    renderFrames();
  }

  // A tile's photo width, dragged on the list page: saved at once, like a move.
  async function saveTileWidth(slug, width) {
    const item = items.find((each) => each.type === 'post' && each.id === slug);
    const saved = item?.entry?.tile || {};
    const tile = { separate: Boolean(saved.separate), image: saved.image || '', alt: saved.alt || '', photoWidth: width };
    try {
      setState('Saving the photo width and rebuilding…', 'busy');
      await api('/api/post/meta', { method: 'POST', body: JSON.stringify({ id: slug, meta: { tile } }) });
      await refreshSite(false);
      reselect();
      setState('Photo width saved locally', 'good');
      refreshChangeCount();
    } catch (error) {
      setState('Saving the width failed', 'bad');
      showToast(error.message, { stay: true });
    }
    rememberFrameViews();
    renderFrames();
  }

  function moveTile(list, slug, direction) {
    if (dirty) { showToast('Save or revert your changes first. Moving a tile saves the new order straight away.'); return; }
    const order = [...(site?.order?.[list] || [])];
    const index = order.indexOf(slug);
    const target = index + (direction === 'up' ? -1 : 1);
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    saveOrder(list, order);
  }

  // A new article or project: a draft, first on its list, opened for writing.
  async function newPost(list) {
    closeMenu();
    if (dirty) { showToast('Save or revert your changes first.'); return; }
    const title = window.prompt(`Title of the new ${list === 'projects' ? 'project' : 'article'}`);
    if (!title?.trim()) return;
    try {
      setState('Making the page and rebuilding…', 'busy');
      const result = await api('/api/post/new', { method: 'POST', body: JSON.stringify({ list, title: title.trim() }) });
      await refreshSite(false);
      refreshChangeCount();
      selectItem(items.find((item) => item.id === result.id), { previewMode: 'page' });
      if (selected?.id === result.id) toggleEditing();
      showToast('New draft. Only Studio shows it until you switch off Draft in Cover.');
    } catch (error) {
      setState('New page failed', 'bad');
      showToast(error.message, { stay: true });
    }
  }

  async function refreshSite(selectInitial = true) {
    site = await api('/api/site', { method: 'GET' });
    items = [...site.pages, ...site.posts];
    renderCardOptions();
    branchElement.textContent = `${site.status.branch || 'Git'} · ${site.status.changes} changed file${site.status.changes === 1 ? '' : 's'}`;
    if (!menuPanel.hidden) renderMenu();
    if (selectInitial) {
      let remembered = null;
      try { remembered = localStorage.getItem('studio-selected'); } catch {}
      selectItem(items.find((item) => item.id === remembered) || items.find((item) => item.id === 'articles') || items[0]);
    }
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
      showToast(error.message, { stay: true });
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
    requestAnimationFrame(() => frame.contentWindow?.scrollTo(0, view.scroll));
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
      showToast(error.message, { stay: true });
    }
  }

  inspectButton.addEventListener('click', () => setInspect(!inspecting));
  codeButton.addEventListener('click', () => {
    if (!codePanel.hidden) { showCodePanel(false); return; }
    showCodePanel(true);
    if (!code.path && selected?.source) openSource(selected.source).catch((error) => showToast(error.message, { stay: true }));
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
    } catch (error) { showToast(error.message, { stay: true }); }
  });
  codeFind.addEventListener('search', () => { if (!codeFind.value) codeResults.hidden = true; });
  codeResults.addEventListener('click', (event) => {
    const hit = findResults[Number(event.target.closest('[data-result]')?.dataset.result)];
    if (hit) openSource(hit.path, hit).catch((error) => showToast(error.message, { stay: true }));
  });
  codeHint.addEventListener('click', (event) => {
    const [kind, index] = (event.target.closest('[data-jump]')?.dataset.jump || '').split('-');
    const target = hintTargets[kind]?.[Number(index)];
    if (target) openSource(target.path, target, true).catch((error) => showToast(error.message, { stay: true }));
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
      showToast(error.message, { stay: true });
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
    // Unsaved writing is kept as a draft; Cover settings and code aren't, so they need a yes.
    const kept = wysiwyg.isDirty() && writeDraft();
    if (!code.dirty && !coverDirty && (!wysiwyg.isDirty() || kept)) return;
    event.preventDefault();
    event.returnValue = '';
  });

  // ---- The page menu ----
  menuButton.addEventListener('click', () => openMenu(menuPanel.hidden));
  menuSearch.addEventListener('input', renderMenu);
  menuSearch.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { closeMenu(); menuButton.focus(); }
    else if (event.key === 'Enter') { event.preventDefault(); menuList.querySelector('[data-item]')?.click(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); menuList.querySelector('[data-item]')?.focus(); }
  });
  menuList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-item]');
    if (button) selectItem(items.find((item) => item.id === button.dataset.item));
  });
  menuList.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { closeMenu(); menuButton.focus(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const rows = Array.from(menuList.querySelectorAll('[data-item]'));
    const next = rows.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) menuSearch.focus();
    else rows[Math.min(next, rows.length - 1)]?.focus();
  });
  document.addEventListener('mousedown', (event) => {
    if (!menuPanel.hidden && !event.target.closest('[data-picker]')) closeMenu();
  });
  document.querySelectorAll('[data-new-post]').forEach((button) => button.addEventListener('click', () => newPost(button.dataset.newPost)));

  editButton.addEventListener('click', toggleEditing);
  saveButton.addEventListener('click', save);
  document.querySelectorAll('.view-options input').forEach((input) => input.addEventListener('change', renderFrames));
  desktopRatioButtons.forEach((button) => button.addEventListener('click', () => setDesktopRatio(button.dataset.desktopRatio)));

  // ---- The Cover panel's controls: the side panel and the expanded view's places work alike.
  [coverBody, placesElement].forEach((root) => root.addEventListener('scroll', () => { lastPanelScroll = Date.now(); }, { passive: true }));
  coverButton.addEventListener('click', () => (selected?.id === 'home' ? openHome(homePanel.hidden) : openCover(coverPanel.hidden)));
  homePanel.querySelector('[data-home-close]').addEventListener('click', () => openHome(false));
  homeBody.addEventListener('change', (event) => { if (event.target.matches('[data-home-slot]')) saveHome(); });
  coverPanel.querySelector('[data-cover-close]').addEventListener('click', () => openCover(false));
  coverPanel.querySelector('[data-cover-cancel]').addEventListener('click', cancelCover);
  coverPanel.querySelector('[data-cover-undo]').addEventListener('click', () => stepCover(-1));
  coverPanel.querySelector('[data-cover-redo]').addEventListener('click', () => stepCover(1));
  expandButton.addEventListener('click', () => setExpanded(!coverPanel.classList.contains('expanded')));
  coverSave.addEventListener('click', save);
  coverFile.addEventListener('change', uploadCoverPhoto);

  function setTileSeparate(on) {
    if (cover.tile.separate === on) return;
    // A tile given its own settings starts from the page's, so nothing jumps.
    if (on && !Object.keys(cover.variants.shared || {}).length) {
      cover.variants.shared = {};
      ['desktop', 'mobile'].forEach((device) => { cover.variants.shared[device] = variantOf('dedicated', device); });
    }
    cover.tile.separate = on;
    coverChanged('shared');
  }

  function handleCoverClick(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled || !cover) return;
    if (button.dataset.coverShow) { setPreviewMode(button.dataset.coverShow); return; }
    if (button.dataset.placesTheme) {
      placesTheme = button.dataset.placesTheme;
      try { localStorage.setItem('studio-places-theme', placesTheme); } catch {}
      renderPlaces();
      return;
    }
    if (button.dataset.tileOwn !== undefined) { setTileSeparate(button.dataset.tileOwn === '1'); return; }
    if (button.dataset.photoAct) {
      const which = button.dataset.photoFor;
      if (button.dataset.photoAct === 'choose') { coverFile.dataset.for = which; coverFile.click(); }
      else if (button.dataset.photoAct === 'remove') setPhoto(which, '', '');
      else {
        picking = picking === which ? null : which;
        renderCover();
        if (picking) loadPagePhotos();
      }
      return;
    }
    if (button.hasAttribute('data-cover-delete')) { deletePost(); return; }
    if (button.dataset.subtileMove !== undefined) {
      const index = Number(button.dataset.subtileMove);
      const next = index + Number(button.dataset.step);
      changeSubtiles((list) => { [list[index], list[next]] = [list[next], list[index]]; });
      return;
    }
    if (button.dataset.subtileRemove !== undefined) { changeSubtiles((list) => list.splice(Number(button.dataset.subtileRemove), 1)); return; }
    if (button.hasAttribute('data-subtile-add-link')) {
      const field = coverPanel.querySelector('[data-subtile-url]');
      const url = (field.value || (cover.repo && !field.value ? cover.repo : '')).trim();
      if (!/^https:\/\/[^\s"'<>]+$/.test(url)) { showToast('Give a link that starts with https://.'); field.focus(); return; }
      addLinkItem(url);
      return;
    }
    if (button.dataset.subtileEdit !== undefined) {
      const ref = cover.subtiles[Number(button.dataset.subtileEdit)];
      const item = items.find((each) => each.type === 'post' && each.id === ref?.post);
      if (item) selectItem(item);
      return;
    }
    if (button.dataset.pick !== undefined) {
      const photo = pagePhotoCache?.photos?.[Number(button.dataset.pick)];
      picking = null;
      if (photo) setPhoto(button.dataset.photoFor, photo.src, photo.alt);
      return;
    }
    handleCropControlClick(event);
  }

  function handleCoverInput(event) {
    if (!cover) return;
    const field = event.target.closest('[data-cover-input]');
    if (field) { setCoverField(field.dataset.coverInput, field.type === 'checkbox' ? field.checked : field.value); return; }
    if (event.target.matches('[data-subtile-text], [data-subtile-photo]')) {
      const which = event.target.matches('[data-subtile-text]') ? 'text' : 'photo';
      const item = cover.subtiles[Number(event.target.dataset[which === 'text' ? 'subtileText' : 'subtilePhoto'])];
      if (event.target.value.trim()) item[which] = event.target.value; else delete item[which];
      markCover();
      refreshCropViews();
      return;
    }
    if (event.target.matches('[data-subtile-title]')) {
      const item = cover.subtiles[Number(event.target.dataset.subtileTitle)];
      if (event.target.value.trim()) item.title = event.target.value; else delete item.title;
      markCover();
      refreshCropViews();
      return;
    }
    handleCropControlInput(event);
  }

  [coverBody, placesElement].forEach((root) => {
    root.addEventListener('click', handleCoverClick);
    root.addEventListener('input', handleCoverInput);
  });
  const handleCoverChange = (event) => {
    if (event.target.matches('[data-subtile-page]') && event.target.value) {
      const post = event.target.value;
      changeSubtiles((list) => list.push({ post }));
      return;
    }
    if (event.target.matches('[data-tile-separate]')) setTileSeparate(event.target.value === '1');
  };
  [coverBody, placesElement].forEach((root) => root.addEventListener('change', handleCoverChange));

  function changeVariant(mode, device, field, value) {
    if (field === 'titlePlacement') { setPlacement(mode, device, value); coverChanged(mode); return; }
    const before = placeBoxOf(mode, device);
    const view = variantOf(mode, device);
    const variant = variantOf(mode, device, true);
    if (field === 'frameAspect' && value === 'free' && view.frameAspect !== 'free') variant.frameRatio = Math.round(clamp(before.ratio || 1, .4, 2.5) * 100) / 100;
    variant[field] = value;
    // A photo that covered its frame keeps covering it in the new shape.
    if (field === 'frameAspect' && Math.abs(view.cropZoom - fillZoom(before)) < .01) variant.cropZoom = fillZoom(placeBoxOf(mode, device));
    coverChanged(mode);
    if (cropDialog.open && cropDialogSurface) renderCropDialog(cropDialogSurface.mode, cropDialogSurface.device);
  }

  function centerCrop(mode, device) {
    Object.assign(variantOf(mode, device, true), { cropX: 50, cropY: 50 });
    coverChanged(mode, { controls: false });
  }

  function openCropDialog(mode, device) {
    if (!coverPanel.classList.contains('expanded')) showPlace(mode);
    cropDialogSurface = { mode, device };
    renderCropDialog(mode, device);
    cropDialog.showModal();
    cropDialog.querySelector('[data-crop-editor]')?.focus();
  }

  async function handleCropControlClick(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled || !cover || !button.dataset.mode) return;
    const { mode, device } = button.dataset;
    if (button.hasAttribute('data-crop-expand')) { openCropDialog(mode, device); return; }
    if (button.hasAttribute('data-crop-reset')) { centerCrop(mode, device); return; }
    if (button.dataset.variantField) {
      if (button.dataset.variantField === 'cropFill' && button.dataset.value === 'match') {
        const sampled = await sampleEdgeColor(imageFor(mode));
        if (sampled) variantOf(mode, device, true).cropColor = sampled;
      }
      changeVariant(mode, device, button.dataset.variantField, button.dataset.value);
      return;
    }
    if (button.dataset.zoomStep) { zoomBy(mode, device, Number(button.dataset.zoomStep)); return; }
    if (button.dataset.zoomTo) {
      variantOf(mode, device, true).cropZoom = button.dataset.zoomTo === 'fill' ? fillZoom(placeBoxOf(mode, device)) : 1;
      coverChanged(mode, { controls: false });
      return;
    }
    if (button.hasAttribute('data-eyedropper')) {
      try {
        if (!window.EyeDropper) {
          button.closest('.crop-outside')?.querySelector('[data-crop-color]')?.click();
          return;
        }
        const result = await new window.EyeDropper().open();
        Object.assign(variantOf(mode, device, true), { cropColor: result.sRGBHex, cropFill: 'match' });
        coverChanged(mode);
      } catch (error) {
        if (error?.name !== 'AbortError') showToast('Could not sample that color.');
      }
    }
  }

  function handleCropControlInput(event) {
    const control = event.target;
    const { mode, device } = control.dataset;
    if (!mode || !cover) return;
    const variant = variantOf(mode, device, true);
    if (control.matches('[data-crop-zoom]')) variant.cropZoom = snapZoom(clamp(Math.exp(Number(control.value)), .2, 5), placeBoxOf(mode, device));
    else if (control.matches('[data-crop-ratio]')) variant.frameRatio = clamp(Number(control.value), .3, 3);
    else if (control.matches('[data-crop-width]')) variant.photoWidth = clamp(Number(control.value), 25, 75);
    else if (control.matches('[data-crop-color]')) Object.assign(variant, { cropColor: control.value, cropFill: 'match' });
    else return;
    coverChanged(mode, { controls: false });
  }

  cropDialog.addEventListener('click', handleCropControlClick);
  cropDialog.addEventListener('input', handleCropControlInput);
  cropDialog.addEventListener('close', () => { cropDialogSurface = null; renderCover(); });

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
    if (!wysiwyg.hasSelection()) { showToast('Click where the photo goes on the page first.'); return; }
    pagePhotoFile.dataset.row = '';
    pagePhotoFile.click();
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
    columns: '<div class="columns"><div class="column"><p>Left column</p></div><div class="column"><p>Right column</p></div></div>',
    // The contents of the page: filled in from its headings every time the site builds.
    contents: '<nav class="toc" data-toc="auto"><p class="toc-title">Contents</p></nav>'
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
    if (choice.startsWith('card:')) { wysiwyg.insertBlock(cardHtml(choice.slice(5))); return; }
    if (blockSnippets[choice]) wysiwyg.insertBlock(blockSnippets[choice]);
  });

  // A card in page text links to any article, project or subtile item. It's saved as an
  // empty <figure data-card>; the site fills it every build (post-cards in .eleventy.js), so
  // this copy only shows it until then.
  function cardHtml(slug) {
    const item = items.find((each) => each.type === 'post' && each.id === slug);
    const entry = item?.entry || {};
    const photo = entry.share?.preview || entry.share?.image || entry.image || entry.tile?.image || '';
    const github = Boolean(item?.link) && /^https:\/\/github\.com\//.test(item.href || '');
    const date = entry.date ? new Intl.DateTimeFormat('en', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(entry.date)) : '';
    return `<figure class="post-card" data-card="${escapeHtml(slug)}"><a class="post-card-link" href="${escapeHtml(item?.href || '')}" data-generated contenteditable="false"><span class="post-card-photo">${photo ? `<img src="${escapeHtml(photo)}" alt="" width="1200" height="630">` : github ? GITHUB_MARK : ''}${photo && github ? `<span class="subtile-badge">${GITHUB_MARK}</span>` : ''}</span><span class="post-card-text"><span class="post-meta"><span class="post-kind">${escapeHtml(item?.kind || '')}</span>${date ? `<time>${date}</time>` : ''}</span><span class="post-card-title">${escapeHtml(item?.title || slug)}</span>${entry.summary ? `<span class="post-card-summary">${escapeHtml(entry.summary)}</span>` : ''}</span></a></figure>`;
  }

  function renderCardOptions() {
    const group = document.querySelector('[data-card-options]');
    if (!group) return;
    group.innerHTML = items.filter((each) => each.type === 'post' && each.href).map((each) => `<option value="card:${escapeHtml(each.id)}">${escapeHtml(each.kind)}: ${escapeHtml(each.title)}</option>`).join('');
  }
  pagePhotoFile.addEventListener('change', async () => {
    const files = Array.from(pagePhotoFile.files);
    pagePhotoFile.value = '';
    if (!files.length) return;
    const mode = pagePhotoFile.dataset.row;
    try { await wysiwyg.insertPhotos(mode === 'text' ? [files[0]] : files, mode === 'text' ? 'text' : mode === '1'); } catch (error) { setState('Photo failed', 'bad'); showToast(error.message, { stay: true }); }
  });
  replacePhotoFile.addEventListener('change', async () => {
    const file = replacePhotoFile.files[0];
    replacePhotoFile.value = '';
    if (!file) return;
    try { await wysiwyg.replacePhoto(file); } catch (error) { setState('Photo failed', 'bad'); showToast(error.message, { stay: true }); }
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

  // Alt+↑ and Alt+↓ move the selected article or project on its list.
  document.addEventListener('keydown', (event) => {
    if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key) || selected?.type !== 'post' || !listOf(selected)) return;
    if (event.target.closest('input, select, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    moveTile(listOf(selected), selected.id, event.key === 'ArrowUp' ? 'up' : 'down');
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
    coverDirty = false;
    pagePhotoCache = null;
    formatbar.hidden = true;
    contextBar.hidden = true;
    photoPop.hidden = true;
    wysiwyg.clearHistory();
    wysiwyg.reset();
    return refreshSite(false).then(async () => {
      reselect();
      editButton.textContent = 'Edit';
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

  // Unsaved edits on the page and in the code panel, for a backup before they're thrown away.
  function unsavedForBackup() {
    const edits = wysiwyg.isDirty() ? wysiwyg.unsavedEdits() : { regions: [], data: [] };
    const codeEdit = code.path && !code.readOnly && code.dirty ? { path: code.path, content: codeText.value } : null;
    return { ...edits, code: codeEdit, any: Boolean(edits.regions.length || edits.data.length || codeEdit) };
  }

  async function revertUnsaved() {
    if (!(dirty || code.dirty || readDraft())) return;
    if (!editing && !wysiwyg.isDirty() && !code.dirty && !coverDirty && readDraft()) {
      // A draft kept in this browser: open it first, so Revert can keep a backup of it.
      toggleEditing();
      showToast('The kept draft is open on the page. Click Revert again to throw it away; Studio keeps a backup.');
      return;
    }
    if (!window.confirm('Throw away your unsaved changes and go back to the last saved version? Studio keeps a backup of them in Publish › Backups.')) return;
    const unsaved = unsavedForBackup();
    let backup = null;
    if (unsaved.any) {
      try {
        backup = (await api('/api/backup', { method: 'POST', body: JSON.stringify({ page: selected?.title || '', regions: unsaved.regions, data: unsaved.data, code: unsaved.code }) })).backup;
      } catch (error) {
        if (!window.confirm(`Studio couldn't keep a backup: ${error.message}\n\nThrow the changes away anyway?`)) return;
      }
    }
    if (code.dirty) await reloadOpenFile();
    clearDraft();
    if (dirty) {
      wysiwyg.dropUnsaved();
      wysiwyg.reset();
      coverDirty = false;
      picking = null;
      cover = selected?.type === 'post' ? coverFrom(selected) : null;
      resetCoverSteps();
      setDirty(false);
      if (!coverPanel.hidden && cover) { renderCover(); renderPlaces(); }
      rememberFrameViews();
      renderFrames();
    }
    setDirty(false);
    showToast(backup ? 'Back to the last saved version. What was thrown away is in Publish › Backups.' : 'Back to the last saved version.');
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


  // Sync: make Studio match the live site. Saved edits in src/ that aren't published are put
  // back, after a backup of them (and of unsaved edits) is kept.
  async function sync() {
    syncButton.disabled = true;
    try {
      setState('Checking the live site…', 'busy');
      const state = await api('/api/changes', { method: 'POST', body: JSON.stringify({ fetch: true }) });
      const site = siteFiles(state);
      const unsavedChanges = dirty || code.dirty;
      const warning = [
        site.length ? `Sync puts ${plural(site.length, 'saved file')} back to the live version:\n\n${site.map((file) => file.path).join('\n')}` : '',
        unsavedChanges ? 'Your unsaved changes go too.' : '',
        site.length || unsavedChanges ? 'Studio keeps a backup of them in Publish › Backups.' : ''
      ].filter(Boolean).join('\n\n');
      if (warning && !window.confirm(`${warning}\n\nSync anyway?`)) { setDirty(dirty); return; }
      setState('Syncing with the live site…', 'busy');
      const unsaved = unsavedForBackup();
      const result = await api('/api/sync', { method: 'POST', body: JSON.stringify({ discard: true, regions: unsaved.regions, data: unsaved.data, code: unsaved.code }) });
      await afterGitChange();
      showChangeCount(result);
      showToast([
        site.length ? `Put back ${plural(site.length, 'file')}.` : '',
        result.pulled ? `Got ${plural(result.pulled, 'update')} from the live site.` : 'Studio matches the live site.',
        result.backup ? 'The backup is in Publish › Backups.' : ''
      ].filter(Boolean).join(' '));
    } catch (error) {
      setState('Sync failed', 'bad');
      showToast(error.message.split('\n')[0]);
      changesLog.textContent = error.message;
      publishNow.disabled = true;
      if (!publishDialog.open) publishDialog.showModal();
    } finally { syncButton.disabled = false; }
  }

  // ---- Backups: what Sync and Revert threw away. Studio keeps the newest 20. ----
  async function openBackups() {
    backupsList.textContent = 'Loading…';
    if (!backupsDialog.open) backupsDialog.showModal();
    try {
      const { backups } = await api('/api/backups', { method: 'GET' });
      backupsList.innerHTML = backups.length ? backups.map((backup) => {
        const files = backup.files.map((file) => file.path.replace(/^src\//, ''));
        const shown = files.length > 6 ? `${files.slice(0, 6).join(', ')} and ${files.length - 6} more` : files.join(', ');
        const date = new Date(backup.date);
        const when = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
        return `<div class="backup-row"><strong>${escapeHtml(backup.label)}</strong><small>${when} · ${plural(files.length, 'file')}${shown ? `: ${escapeHtml(shown)}` : ''}</small><button class="button button-quiet" type="button" data-restore="${escapeHtml(backup.ref)}">Restore</button></div>`;
      }).join('') : '<p>No backups yet. Sync and Revert keep one before they throw anything away.</p>';
    } catch (error) { backupsList.textContent = error.message; }
  }

  async function restoreFromBackup(event) {
    const button = event.target.closest('[data-restore]');
    if (!button) return;
    if (dirty || code.dirty) { showToast('Save or revert your unsaved changes first.'); return; }
    if (!window.confirm('Put this backup\'s files back as they were? Studio keeps a backup of how they are now.')) return;
    button.disabled = true;
    try {
      setState('Restoring the backup…', 'busy');
      const result = await api('/api/backups/restore', { method: 'POST', body: JSON.stringify({ ref: button.dataset.restore }) });
      await afterGitChange();
      refreshChangeCount();
      showToast(`Put back ${plural(result.restored, 'file')}. Publish when you're ready.`);
      openBackups();
    } catch (error) {
      setState('Restore failed', 'bad');
      showToast(error.message, { stay: true });
      button.disabled = false;
    }
  }

  syncButton.addEventListener('click', sync);
  revertButton.addEventListener('click', revertUnsaved);
  publishOpenButton.addEventListener('click', openPublish);
  publishNow.addEventListener('click', publishSaved);
  document.querySelector('[data-undo-publish]').addEventListener('click', undoLastPublish);
  document.querySelector('[data-open-backups]').addEventListener('click', openBackups);
  backupsList.addEventListener('click', restoreFromBackup);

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
