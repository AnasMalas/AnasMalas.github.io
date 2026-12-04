// Studio's on-page editor.
//
// Preview pages mark each part of their template that can be written back
// (data-studio-region, from tools/studio-annotate.js). In edit mode those parts are
// typed into directly. Saving sends each changed part's HTML, with code chips and
// code-bearing tags put back to their source, and the server replaces exactly that range
// of the template. Text that comes from a JSON data file is edited in that file.
(function () {
  const BLOCK_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'FIGURE', 'BLOCKQUOTE', 'UL', 'OL', 'DETAILS', 'SECTION', 'DIV', 'PRE', 'TABLE', 'HR', 'ASIDE', 'HEADER', 'FOOTER', 'ARTICLE', 'DL', 'NAV']);
  // Links and spans laid out as blocks (cards, rows) move like blocks too.
  const isBlock = (node) => BLOCK_TAGS.has(node.tagName)
    || (['A', 'SPAN'].includes(node.tagName) && !['inline', 'inline-block', 'contents'].includes(node.ownerDocument.defaultView.getComputedStyle(node).display));
  // A region that is one of these is a single line or block: Enter adds a line break.
  const SINGLE_HOSTS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'SPAN', 'A', 'FIGCAPTION', 'SUMMARY', 'DT', 'DD', 'LABEL', 'TD', 'TH', 'SMALL', 'STRONG', 'EM', 'B', 'I', 'CODE', 'PRE']);
  const BOOLEAN_ATTRIBUTES = ['open', 'hidden', 'disabled', 'checked', 'async', 'defer', 'download', 'novalidate', 'readonly', 'required', 'selected', 'multiple', 'autoplay', 'controls', 'loop', 'muted', 'playsinline', 'reversed', 'allowfullscreen', 'default', 'inert'];
  const PASTE_TAGS = new Set(['P', 'BR', 'STRONG', 'EM', 'A', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'CODE', 'PRE', 'SUP', 'SUB', 'HR', 'KBD', 'MARK', 'SMALL', 'S', 'DEL', 'INS', 'U', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'IMG']);
  // Attributes kept on pasted elements.
  const PASTE_ATTRIBUTES = { A: ['href'], IMG: ['src', 'alt'], OL: ['start'], TH: ['colspan', 'rowspan'], TD: ['colspan', 'rowspan'] };
  // Inline HTML that can be typed or pasted as text: <sup>2</sup>, <kbd>MODE</kbd>.
  const INLINE_HTML = 'sup|sub|kbd|mark|small|s|del|ins|u|b|i|strong|em|code';
  // Typed after inline Markdown so the caret leaves the new bold, italic or link; removed on save.
  const CARET_SPACER = '​';

  // ---- Markdown: pasted Markdown text becomes blocks, and typed shortcuts format as you go ----
  const safeHref = (href) => (/^(https?:|mailto:|\/|#|\.)/i.test(href) || !/^[a-z][a-z0-9+.-]*:/i.test(href) ? href : '#');

  function markdownInline(text) {
    const codes = [];
    const attribute = (value) => safeHref(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    let html = String(text).replace(/`([^`]+)`/g, (_, code) => { codes.push(code); return `\u0001${codes.length - 1}\u0001`; });
    html = html.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    // Inline HTML from the allowed list comes back as tags; anything else stays as text.
    html = html.replace(new RegExp(`&lt;(/?)(${INLINE_HTML}|br)\\s*/?&gt;`, 'gi'), (_, slash, tag) => `<${slash}${tag.toLowerCase()}>`);
    html = html.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => `<img src="${attribute(src)}" alt="${alt.replace(/"/g, '&quot;')}">`)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => `<a href="${attribute(href)}">${label}</a>`)
      .replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, (_, url) => `<a href="${attribute(url)}">${url}</a>`)
      .replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, (_, lead, url) => `${lead}<a href="${attribute(url)}">${url}</a>`)
      .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/(^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~([^~]+)~~/g, '<del>$1</del>')
      .replace(/(^|[^~])~([^~\s]+)~(?!~)/g, '$1<sub>$2</sub>')
      .replace(/\^([^^\s]+)\^/g, '<sup>$1</sup>')
      .replace(/==([^=]+)==/g, '<mark>$1</mark>');
    return html.replace(/\u0001(\d+)\u0001/g, (_, index) => `<code>${codes[Number(index)].replace(/&/g, '&amp;').replace(/</g, '&lt;')}</code>`);
  }

  // A Markdown table: a header row, a |---|---| line, then rows.
  function markdownTable(rows) {
    const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    const head = cells(rows[0]);
    const body = rows.slice(2).map(cells);
    return `<table><thead><tr>${head.map((cell) => `<th>${markdownInline(cell)}</th>`).join('')}</tr></thead><tbody>${body.map((row) => `<tr>${row.map((cell) => `<td>${markdownInline(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function markdownToHtml(text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let paragraph = [];
    let list = null;
    let quote = [];
    const flush = () => {
      // Two spaces or a backslash at the end of a line is a line break.
      if (paragraph.length) out.push(`<p>${paragraph.map((line, index) => markdownInline(line.replace(/(\s{2,}|\\)$/, '')) + (index === paragraph.length - 1 ? '' : /(\s{2,}|\\)$/.test(line) ? '<br>' : ' ')).join('')}</p>`);
      if (quote.length) out.push(`<blockquote><p>${markdownInline(quote.join(' '))}</p></blockquote>`);
      if (list) out.push(`<${list.tag}>${list.items.map((item) => `<li>${markdownInline(item)}</li>`).join('')}</${list.tag}>`);
      paragraph = []; quote = []; list = null;
    };
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      let match;
      if (/^\s*```/.test(line)) {
        flush();
        const code = [];
        for (index += 1; index < lines.length && !/^\s*```/.test(lines[index]); index += 1) code.push(lines[index]);
        out.push(`<pre><code>${code.join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</code></pre>`);
      } else if (!line.trim()) {
        flush();
      } else if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[index + 1] || '')) {
        flush();
        const rows = [line, lines[index + 1]];
        for (index += 2; index < lines.length && /^\s*\|/.test(lines[index]); index += 1) rows.push(lines[index]);
        index -= 1;
        out.push(markdownTable(rows));
      } else if ((match = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
        flush();
        const level = Math.min(match[1].length, 4);
        out.push(`<h${level}>${markdownInline(match[2])}</h${level}>`);
      } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        flush();
        out.push('<hr>');
      } else if ((match = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/))) {
        const tag = /\d/.test(match[1]) ? 'ol' : 'ul';
        if (paragraph.length || quote.length || (list && list.tag !== tag)) flush();
        list ||= { tag, items: [] };
        list.items.push(match[2]);
      } else if ((match = line.match(/^>\s?(.*)$/))) {
        if (paragraph.length || list) flush();
        quote.push(match[1]);
      } else if (list && /^\s{2,}\S/.test(line)) {
        list.items[list.items.length - 1] += ` ${line.trim()}`;
      } else {
        if (list || quote.length) flush();
        // Leading space goes; trailing space stays, since two spaces mean a line break.
        paragraph.push(line.replace(/^\s+/, ''));
      }
    }
    flush();
    return out.join('');
  }

  // The browser types a non-breaking space next to links, bold and the like to keep it while
  // editing. Next to those tags it's a plain space; "20&nbsp;mV" and the like are left alone.
  const plainSpaces = (html) => html
    .replace(new RegExp(`(</(?:${INLINE_HTML}|a)>)&nbsp;`, 'gi'), '$1 ')
    .replace(new RegExp(`&nbsp;(?=<(?:${INLINE_HTML}|a)[\\s>])`, 'gi'), ' ');

  const looksLikeMarkdown = (text) => / {2,}\n\S/.test(text) || /^(#{1,6}\s|\s*[-*+]\s|\s*\d+[.)]\s|>\s|\s*```|\s*\|.*\|)/m.test(text)
    || /\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\)|`[^`\n]+`|~~[^~\n]+~~|==[^=\n]+==|\^[^^\s]+\^/.test(text)
    || new RegExp(`<(${INLINE_HTML})>[^<]*</\\1>`, 'i').test(text);
  // Text holders: typing inside one stays inside it.
  const TEXT_HOSTS = 'p, h1, h2, h3, h4, h5, h6, li, figcaption, summary, td, th, dt, dd, pre, a, span, label';
  // A photo is an <img>, or a <video> that plays like a GIF.
  const MEDIA = 'img, video';
  // The file Studio knows a photo or video by (a video's first source, or its poster).
  const mediaSrc = (element) => ((element.tagName === 'VIDEO'
    ? element.querySelector('source')?.getAttribute('src') || element.getAttribute('poster')
    : element.getAttribute('src')) || '').split('?')[0];
  // What the first Ctrl+A selects: the innermost of these around the cursor.
  const SELECT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, figcaption, td, th, dt, dd, pre, summary, blockquote';
  // Rows and grids lay out their children side by side: new text goes after them, not into them.
  const isLayoutBox = (node) => ['flex', 'inline-flex', 'grid', 'inline-grid'].includes(node.ownerDocument.defaultView.getComputedStyle(node).display);

  // What each part of a page is called in the path and on the label.
  const CLASS_NAMES = [
    ['.columns', 'Columns'],
    ['.column', 'Column'],
    ['.gallery, .bcv2-gallery', 'Photo gallery'],
    ['.gallery-row, .bcv2-gallery-row', 'Photo row'],
    ['.gallery-caption', 'Row caption'],
    ['.update-card', 'Note box'],
    ['.toc', 'Contents'],
    ['.note-body', 'Page body'],
    ['.note-hero', 'Page header'],
    ['.callout, .bcv2-callout', 'Callout'],
    ['.bcv2-specs', 'Spec chips']
  ];
  const TAG_NAMES = { P: 'Paragraph', H1: 'Title', H2: 'Heading', H3: 'Subheading', H4: 'Small heading', H5: 'Small heading', H6: 'Small heading', UL: 'List', OL: 'Numbered list', LI: 'List item', FIGURE: 'Photo', BLOCKQUOTE: 'Quote', DETAILS: 'Collapsible section', SECTION: 'Section', ARTICLE: 'Page', HEADER: 'Header', FOOTER: 'Footer', ASIDE: 'Side box', HR: 'Divider', TABLE: 'Table', PRE: 'Code block', DL: 'Definition list', A: 'Link block' };
  function nameOf(element) {
    const known = CLASS_NAMES.find(([selector]) => element.matches(selector));
    const firstClass = Array.from(element.classList).find((name) => !name.startsWith('studio-'));
    let name = element.tagName === 'DETAILS' ? 'Section' : known ? known[1] : TAG_NAMES[element.tagName] || (firstClass ? `Box · ${firstClass}` : 'Box');
    if (element.tagName === 'FIGURE' && element.querySelector('video') && !element.querySelector('img')) name = 'Video';
    // Sections and boxes with a title of their own are named by it: "Section: Instructions".
    const summary = element.tagName === 'DETAILS' ? element.querySelector(':scope > summary') : null;
    const title = summary
      ? summary.querySelector('[class*="title"], h2, h3, h4, strong') || summary
      : (['SECTION', 'ASIDE', 'DIV'].includes(element.tagName) ? element.querySelector(':scope > h2, :scope > h3, :scope > h4') : null);
    const text = title?.textContent.replace(/[\s​]+/g, ' ').trim();
    if (text) name += `: ${text.length > 28 ? `${text.slice(0, 27)}…` : text}`;
    return name;
  }

  const STYLE = `
    html.studio-editing [data-studio-region] { outline: 1px dashed #0c857d66; outline-offset: 4px; cursor: text; }
    html.studio-editing [data-studio-region]:hover { outline-color: #0c857dcc; }
    html.studio-editing [data-studio-region]:focus { outline: 2px solid #0c857d; }
    html.studio-editing [data-studio-data] { outline: 1px dotted #6f8cff99; outline-offset: 3px; cursor: text; }
    html.studio-editing [data-studio-data]:focus { outline: 2px solid #6f8cff; }
    html.studio-editing .studio-chip { border-radius: 3px; background: #ff8a3d1c; box-shadow: inset 0 -2px #ff8a3d99; cursor: pointer; }
    html.studio-editing .studio-chip:hover, html.studio-editing .studio-chip.studio-picked { background: #ff8a3d3a; }
    html.studio-editing .studio-block { outline: 2px solid #ff8a3d !important; outline-offset: 2px; }
    html.studio-editing .studio-picked:not(.studio-chip) { outline: 2px dashed #ff8a3d !important; outline-offset: 2px; }
    html.studio-editing [data-studio-region] [hidden], html.studio-editing [data-studio-region][hidden] { display: block !important; opacity: .6; outline: 1px dashed #e6b45c; }
    html.studio-editing [data-studio-region] span[hidden], html.studio-editing [data-studio-region] a[hidden] { display: inline !important; }
    html.studio-editing summary { cursor: text; }
    html.studio-editing :is(img, video) { cursor: pointer; }
    html.studio-editing .studio-crumb-hover { outline: 2px dashed #ff8a3d !important; outline-offset: 2px; background-color: #ff8a3d14; }
    html.studio-editing [data-studio-region] :is(img, video) { -webkit-user-drag: none; }
    html.studio-editing [data-studio-region][contenteditable="true"] :is(img, video) { cursor: grab; }
    html.studio-editing .studio-drag-source { opacity: .35; }
    #studio-drag-ghost { position: fixed; z-index: 2147483647; width: 150px; pointer-events: none; border: 2px solid #ff8a3d; border-radius: 4px; box-shadow: 0 10px 30px #0006; opacity: .9; transform: translate(-50%, -60%); }
    #studio-drop-bar { position: absolute; z-index: 2147483647; pointer-events: none; border-radius: 3px; background: #ff8a3d; box-shadow: 0 0 0 2px #ffffffcc; }
    #studio-drop-bar::after { content: attr(data-hint); position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 1px 7px; border-radius: 3px; background: #ff8a3d; color: #1b120b; font: 600 11px/1.5 "Segoe UI", system-ui, sans-serif; white-space: nowrap; }
    .studio-col-handle { position: absolute; z-index: 2147483646; width: 12px; margin-left: -6px; cursor: col-resize; touch-action: none; }
    .studio-col-handle::after { content: ''; position: absolute; top: 0; bottom: 0; left: 5px; width: 2px; border-radius: 1px; background: #ff8a3d; }
    html.studio-xray :where([data-studio-region] :is(p, h1, h2, h3, h4, h5, h6, li, pre, hr, figcaption)) { outline: 1px dotted #0c857d99; }
    html.studio-xray :where([data-studio-region], [data-studio-region] :is(.columns, .column, .gallery, .gallery-row, .bcv2-gallery, .bcv2-gallery-row, figure, .update-card, details, section, ul, ol, blockquote, table)) { outline: 1px dashed #ff8a3dcc; outline-offset: -1px; }
    html.studio-xray :where([data-studio-region] :is(.column, .gallery-row > figure, .bcv2-gallery-row > figure)) { background-color: #ff8a3d0d; }
    .studio-xray-tag { position: absolute; z-index: 2147483645; pointer-events: none; padding: 0 5px; border-radius: 0 0 3px 0; background: #ff8a3dd0; color: #1b120b; font: 600 10px/1.5 "Segoe UI", system-ui, sans-serif; white-space: nowrap; }
    #studio-resize-handle { position: absolute; z-index: 2147483647; width: 14px; height: 14px; margin: -7px 0 0 -7px; border: 2px solid #fff; border-radius: 3px; background: #ff8a3d; box-shadow: 0 1px 4px #0006; cursor: nwse-resize; touch-action: none; }
    #studio-block-label { position: absolute; z-index: 2147483647; pointer-events: none; padding: 1px 7px; border-radius: 3px 3px 0 0; background: #ff8a3d; color: #1b120b; font: 600 11px/1.5 "Segoe UI", system-ui, sans-serif; letter-spacing: 0; white-space: nowrap; }
    #studio-space, #studio-space-hover { position: absolute; z-index: 2147483644; box-sizing: border-box; pointer-events: none; }
    #studio-space-hover { border-block: 1px dashed #ff8a3daa; background: #ff8a3d10; }
    #studio-space { border-block: 2px solid #ff8a3d; background: repeating-linear-gradient(135deg, #ff8a3d2a 0 6px, #ff8a3d0c 6px 12px); }
    #studio-space span { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 0 7px; border-radius: 3px; background: #ff8a3d; color: #1b120b; font: 600 11px/1.5 "Segoe UI", system-ui, sans-serif; letter-spacing: 0; white-space: nowrap; }
    #studio-space-handle { position: absolute; z-index: 2147483647; height: 12px; margin-top: -6px; cursor: ns-resize; touch-action: none; }
    #studio-space-handle::after { content: ''; position: absolute; left: 50%; top: 4px; width: 48px; height: 4px; margin-left: -24px; border-radius: 2px; background: #ff8a3d; box-shadow: 0 0 0 2px #fff; }
    html.studio-editing .studio-empty-caption { position: relative; min-height: 1.4em; }
    html.studio-editing .studio-empty-caption::before { content: 'Write a caption'; position: absolute; left: 0; top: 0; color: #0c857d; opacity: .8; pointer-events: none; }
    html.studio-editing .studio-empty-block { position: relative; min-height: 1.4em; }
    html.studio-editing .studio-empty-block::before { content: 'Empty column: type here, or drag a photo in'; position: absolute; left: 0; top: 0; color: #0c857d; opacity: .8; pointer-events: none; }
  `;

  const encode = (text) => encodeURIComponent(text);
  const decode = (text) => decodeURIComponent(text);
  const escapeAttribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const escapeHtml = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Sets an attribute in a tag's source text, keeping any {{ }} in the other attributes.
  function setAttributeInTag(tag, name, value) {
    const pattern = new RegExp(`(\\s)${name}(\\s*=\\s*("[^"]*"|'[^']*'|[^\\s>]+))?(?=[\\s/>])`, 'i');
    if (value === null || value === undefined) return tag.replace(pattern, '');
    const attribute = `${name}="${escapeAttribute(value)}"`;
    if (pattern.test(tag)) return tag.replace(pattern, (_, space) => `${space}${attribute}`);
    return tag.replace(/\s*(\/?)>$/, (_, slash) => ` ${attribute}${slash ? ' /' : ''}>`);
  }

  function attributeInTag(tag, name) {
    const match = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
    return match ? (match[2] ?? match[3] ?? match[4]) : null;
  }

  window.createStudioWysiwyg = function (host) {
    const dirtyRegions = new Set();
    const dataEdits = new Map();
    const boundDocuments = new WeakSet();
    const syncTimers = new Map();
    const dataMatches = new Map();
    let lastFrame = null;
    let current = { frame: null, region: null, block: null, target: null, range: null };
    let pickedBlock = null;
    // The blocks from the editable part down to the selected one, for the path in the bar.
    let currentPath = [];
    // A draft to put back as each preview loads (autosave), and how each part looked on load.
    let pendingDraft = null;
    let draftNotice = false;
    // What was typed while a save ran: put back into the rebuilt page (applyLate).
    let lateEdits = null;

    const frames = () => host.frames().filter((frame) => frame.contentDocument);
    const regionsWithId = (document, id) => Array.from(document.querySelectorAll('[data-studio-region]')).filter((region) => region.dataset.studioRegion === id);
    const isDirty = () => dirtyRegions.size > 0 || Array.from(dataEdits).some(([original, value]) => original !== value);
    const fileOf = (region) => (region?.dataset.studioRegion || '').split(':')[0];

    function editableRegions(document) {
      const all = Array.from(document.querySelectorAll('[data-studio-region]'));
      const counts = new Map();
      all.forEach((region) => counts.set(region.dataset.studioRegion, (counts.get(region.dataset.studioRegion) || 0) + 1));
      // A region shown more than once on a page is a repeated template piece: edit it in code.
      return all.filter((region) => counts.get(region.dataset.studioRegion) === 1 && !region.closest('[data-studio-field]'));
    }

    function markDirty(frame, region) {
      lastFrame = frame;
      dirtyRegions.add(region.dataset.studioRegion);
      scheduleSync(frame, region);
      notePending(frame, region);
      host.markDirty();
      placeLabel();
    }

    // ---- Undo and redo ----
    // Every change to the page is a step: each action from the bar, each drag, and typing up
    // to a pause or a click elsewhere. Ctrl+Z goes back a step; Ctrl+Y or Ctrl+Shift+Z goes
    // forward. A step keeps each changed part's HTML before and after it. Each page keeps its
    // last UNDO_DEPTH steps, through saves, until Studio's tab is closed or reloaded.
    const UNDO_DEPTH = 1000;
    // Studio's own marks, which a step doesn't record.
    const TRANSIENT = ['studio-block', 'studio-picked', 'studio-crumb-hover', 'studio-drag-source', 'studio-empty-caption', 'studio-empty-block'];
    const histories = new Map();
    // Each part's HTML as of the last step, and as it was saved.
    const committed = new Map();
    const loaded = new Map();
    // Parts changed since the last step.
    const pending = new Map();
    const regionKeys = new WeakMap();
    let pendingSince = 0;
    let commitTimer = null;
    let gesture = 0;
    let quiet = false;
    let lastCaret = null;
    let caretBefore = null;

    const pagePath = (frame) => frame?.contentWindow?.location.pathname || '';
    const liveFrame = () => (lastFrame?.isConnected && lastFrame.contentDocument ? lastFrame : frames()[0]) || null;

    function historyFor(page) {
      if (!histories.has(page)) histories.set(page, { undo: [], redo: [], saved: 0 });
      return histories.get(page);
    }

    // A part is known by its file and its place among that file's parts on the page. Its
    // offsets change when a save makes it longer or shorter; its place doesn't.
    function regionKey(region) {
      if (!regionKeys.has(region)) {
        const file = fileOf(region);
        const same = editableRegions(region.ownerDocument).filter((each) => fileOf(each) === file);
        regionKeys.set(region, `${file}#${same.indexOf(region)}`);
      }
      return regionKeys.get(region);
    }

    function regionByKey(document, key) {
      if (!document || !key) return null;
      const cut = key.lastIndexOf('#');
      const file = key.slice(0, cut);
      return editableRegions(document).filter((each) => fileOf(each) === file)[Number(key.slice(cut + 1))] || null;
    }

    // A copy without Studio's marks (outlines, the empty-column line), so two versions
    // compare by what's saved.
    function normalized(node) {
      const clone = node.cloneNode(true);
      if (clone.nodeType !== 1) return clone;
      clone.querySelectorAll('.studio-empty-block').forEach((each) => { if (isEmptyText(each)) each.remove(); });
      [clone, ...clone.querySelectorAll('[class]')].forEach((each) => {
        if (!each.hasAttribute('class')) return;
        each.classList.remove(...TRANSIENT);
        if (!each.classList.length) each.removeAttribute('class');
      });
      return clone;
    }
    const snapshot = (region) => normalized(region).innerHTML;

    // Two versions of a part's HTML that differ only in attribute order are the same.
    function sameHtml(a, b) {
      if (a === b) return true;
      if (a === undefined || b === undefined) return false;
      const parse = (html) => { const template = document.createElement('template'); template.innerHTML = html; return template.content; };
      return parse(a).isEqualNode(parse(b));
    }

    // Where the caret is in a part: the child indexes down to its node, and the offset there.
    function caretOf(frame) {
      const selection = frame?.contentWindow?.getSelection();
      if (!selection?.rangeCount) return null;
      const node = selection.anchorNode;
      const element = node?.nodeType === 1 ? node : node?.parentElement;
      const region = element?.closest('[data-studio-region][contenteditable="true"]');
      if (!region) return null;
      const path = [];
      for (let each = node; each && each !== region; each = each.parentNode) path.unshift(Array.prototype.indexOf.call(each.parentNode.childNodes, each));
      return { key: regionKey(region), path, offset: selection.anchorOffset };
    }

    // Puts the caret back. Returns what to select: the photo just before the caret, or the
    // element the caret is in.
    function putCaret(frame, caret) {
      const region = caret && regionByKey(frame.contentDocument, caret.key);
      if (!region) return null;
      let node = region;
      let whole = true;
      for (const index of caret.path) {
        if (!node.childNodes[index]) { whole = false; break; }
        node = node.childNodes[index];
      }
      const range = frame.contentDocument.createRange();
      if (node.nodeType === 1 && node !== region && (node.matches(MEDIA) || node.tagName === 'BR')) range.setStartAfter(node);
      else {
        const length = node.nodeType === 3 ? node.length : node.childNodes.length;
        range.setStart(node, whole ? Math.min(caret.offset, length) : length);
      }
      range.collapse(true);
      frame.contentWindow.focus();
      region.focus({ preventScroll: true });
      const selection = frame.contentWindow.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      current.range = range.cloneRange();
      const container = range.startContainer;
      const before = container.nodeType === 1 ? container.childNodes[range.startOffset - 1] : null;
      if (before?.nodeType === 1 && before.matches(MEDIA)) return before;
      return container.nodeType === 1 ? container : container.parentElement;
    }

    function notePending(frame, region) {
      if (quiet) return;
      const key = regionKey(region);
      if (!committed.has(key)) return;
      const fresh = !pending.size;
      if (fresh) { pendingSince = Date.now(); caretBefore = lastCaret; }
      pending.set(key, { frame, document: frame.contentDocument });
      if (fresh) reportHistory();
      if (gesture) return;
      clearTimeout(commitTimer);
      // Typing makes a step at each pause, and at least every few seconds.
      commitTimer = setTimeout(commit, Date.now() - pendingSince > 2500 ? 0 : 700);
    }

    // Ends the step in progress: records what changed since the last one.
    function commit() {
      clearTimeout(commitTimer);
      commitTimer = null;
      if (!pending.size) return null;
      const changes = [];
      let frame = null;
      for (const [key, { frame: each, document }] of pending) {
        if (each.contentDocument !== document) continue;
        const region = regionByKey(document, key);
        const before = committed.get(key);
        if (!region || before === undefined) continue;
        const after = snapshot(region);
        if (after === before) continue;
        changes.push({ key, before, after });
        committed.set(key, after);
        frame ||= each;
      }
      pending.clear();
      if (!changes.length) { reportHistory(); return null; }
      const history = historyFor(pagePath(frame));
      // A change after undoing past the save: the saved version can't be reached again.
      if (history.saved > history.undo.length) history.saved = -1;
      const entry = { changes, caretBefore, caretAfter: caretOf(frame) };
      history.undo.push(entry);
      history.redo = [];
      if (history.undo.length > UNDO_DEPTH) { history.undo.shift(); history.saved -= 1; }
      reportHistory();
      return entry;
    }

    // One action from the bar, a paste or a drop: one step of its own.
    function step(run) {
      commit();
      try { return run(); } finally { commit(); }
    }

    // A drag (a photo's corner, a space, a column line) is one step however long it lasts.
    function beginGesture() { commit(); gesture += 1; }
    function endGesture() { gesture = Math.max(0, gesture - 1); if (!gesture) commit(); }

    function reportHistory() {
      const frame = liveFrame();
      const history = frame ? histories.get(pagePath(frame)) : null;
      host.history?.({ undo: (history?.undo.length || 0) + (pending.size ? 1 : 0), redo: pending.size ? 0 : (history?.redo.length || 0) });
    }

    // After a step is undone or redone: the part's new state is the last step, and it's
    // unsaved unless it matches the saved version.
    function settle(frame, key) {
      const region = regionByKey(frame.contentDocument, key);
      if (!region) return;
      const now = snapshot(region);
      committed.set(key, now);
      if (sameHtml(loaded.get(key), now)) dirtyRegions.delete(region.dataset.studioRegion);
      else dirtyRegions.add(region.dataset.studioRegion);
    }

    async function travel(back) {
      commit();
      const frame = liveFrame();
      if (!frame) return;
      const history = historyFor(pagePath(frame));
      const entry = (back ? history.undo : history.redo).pop();
      if (!entry) { host.toast(back ? 'Nothing to undo.' : 'Nothing to redo.'); return; }
      (back ? history.redo : history.undo).push(entry);
      cancelPhotoDrag?.();
      spacePick = null;
      pickedBlock = null;
      let changed = null;
      quiet = true;
      try {
        entry.changes.forEach(({ key, before, after }) => {
          frames().forEach((each) => {
            const region = regionByKey(each.contentDocument, key);
            if (!region) return;
            const id = region.dataset.studioRegion;
            clearTimeout(syncTimers.get(id));
            syncTimers.delete(id);
            const node = morph(region, back ? before : after);
            if (each === frame && !changed) changed = node === region ? null : node;
          });
          settle(frame, key);
        });
      } finally { quiet = false; }
      lastFrame = frame;
      if (isDirty()) host.markDirty(); else host.markClean?.();
      const element = changed?.nodeType === 1 ? changed : changed?.parentElement;
      // What changed comes into view.
      if (element?.isConnected) {
        const box = element.getBoundingClientRect();
        if (box.bottom < 0 || box.top > frame.contentWindow.innerHeight) element.scrollIntoView({ block: 'center' });
      }
      const at = putCaret(frame, back ? entry.caretBefore : entry.caretAfter);
      updateCurrent(frame, at || element || regionByKey(frame.contentDocument, entry.changes[0].key));
      reportHistory();
      if (entry.photo) await restoreQuality(entry, back, frame);
    }

    // A photo quality change rewrote the photo's files, so undoing or redoing it makes that
    // quality's files again.
    async function restoreQuality(entry, back, frame) {
      const { src, from, to } = entry.photo;
      const level = back ? from : to;
      if (!level || !host.photoLevel) return;
      const base = (url) => url.replace(/-\d+\.\w+$/, '');
      try {
        const images = await host.photoLevel(src, level);
        const stamp = `?studio-v=${Date.now()}`;
        quiet = true;
        try {
          frames().forEach((each) => each.contentDocument.querySelectorAll('[data-studio-region] img, [data-studio-region] video').forEach((media) => {
            if (base(mediaSrc(media)) === base(src)) putPhotoFiles(media, images, stamp);
          }));
        } finally { quiet = false; }
        entry.changes.forEach(({ key }) => settle(frame, key));
        if (isDirty()) host.markDirty(); else host.markClean?.();
        if (current.frame) updateCurrent(current.frame, current.target || current.block || current.region);
      } catch (error) {
        host.toast(`The photo's files weren't remade: ${error.message}`);
      }
    }

    // Makes a part's content match a step's HTML, changing only what differs, so the photos
    // and videos around a change stay loaded. Returns the first thing that changed.
    function morph(target, html) {
      const template = target.ownerDocument.createElement('template');
      template.innerHTML = html;
      return morphChildren(target, template.content);
    }

    function syncAttributes(target, source) {
      Array.from(target.attributes).forEach(({ name }) => { if (!source.hasAttribute(name)) target.removeAttribute(name); });
      Array.from(source.attributes).forEach(({ name, value }) => { if (target.getAttribute(name) !== value) target.setAttribute(name, value); });
    }

    function morphChildren(target, source) {
      const now = Array.from(target.childNodes);
      const next = Array.from(source.childNodes);
      const same = (a, b) => a.nodeType === b.nodeType && (a.nodeType === 1 ? normalized(a).isEqualNode(b) : a.nodeValue === b.nodeValue);
      let start = 0;
      while (start < now.length && start < next.length && same(now[start], next[start])) start += 1;
      let end = 0;
      while (end < now.length - start && end < next.length - start && same(now[now.length - 1 - end], next[next.length - 1 - end])) end += 1;
      const old = now.slice(start, now.length - end);
      const fresh = next.slice(start, next.length - end);
      if (!old.length && !fresh.length) return null;
      // One element changed: change it in place.
      if (old.length === 1 && fresh.length === 1 && old[0].nodeType === 1 && fresh[0].nodeType === 1 && old[0].tagName === fresh[0].tagName) {
        syncAttributes(old[0], fresh[0]);
        const inner = morphChildren(old[0], fresh[0]);
        if (old[0].tagName === 'VIDEO') old[0].load();
        return inner || old[0];
      }
      const after = end ? now[now.length - end] : null;
      old.forEach((node) => node.remove());
      let first = null;
      fresh.forEach((node) => {
        const copy = target.ownerDocument.importNode(node, true);
        target.insertBefore(copy, after);
        if (!first && copy.nodeType === 1) first = copy;
      });
      return first || (after?.nodeType === 1 ? after : null) || target;
    }

    // Revert: the page goes back to its saved version, and so does its history.
    function dropUnsaved() {
      clearTimeout(commitTimer);
      pending.clear();
      const frame = liveFrame();
      if (!frame) return;
      const history = historyFor(pagePath(frame));
      while (history.undo.length < history.saved && history.redo.length) history.undo.push(history.redo.pop());
      if (history.saved < 0 || history.undo.length < history.saved) { history.undo = []; history.saved = 0; }
      else history.undo.length = history.saved;
      history.redo = [];
      reportHistory();
    }

    // The files changed outside the page editor (Sync, the code panel): old steps no longer fit.
    function clearHistory() {
      clearTimeout(commitTimer);
      pending.clear();
      histories.clear();
      reportHistory();
    }

    // A short string hash: a draft is only put back into a part that still looks as it did.
    function hash(text) {
      let value = 2166136261;
      for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619);
      return (value >>> 0).toString(36) + text.length.toString(36);
    }

    function applyDraft(frame) {
      if (!pendingDraft) return;
      let applied = 0;
      pendingDraft.regions.forEach(({ id, base, html }) => {
        const region = regionsWithId(frame.contentDocument, id)[0];
        if (!region || hash(region.innerHTML) !== base) return;
        region.innerHTML = html;
        dirtyRegions.add(id);
        applied += 1;
      });
      pendingDraft.data.forEach(([original, value]) => dataEdits.set(original, value));
      if (applied || pendingDraft.data.length) {
        lastFrame = lastFrame || frame;
        host.markDirty();
        if (!draftNotice) { draftNotice = true; host.toast('Your unsaved draft is back. Revert throws it away.'); }
      }
    }

    // A save moves the parts after the saved text in its file, so a part typed in during the
    // save is found again by its file and its place among that file's parts on the page.
    const fileOfRegion = (id) => String(id).replace(/:\d+:\d+$/, '');
    const fileRegionIds = (document, file) => [...new Set(Array.from(document.querySelectorAll('[data-studio-region]'), (region) => region.dataset.studioRegion))]
      .filter((id) => fileOfRegion(id) === file);

    // After a save's reply: the parts and data text that changed since it was sent.
    function editsSince(source, sent, sentData) {
      commit();
      flushSyncs();
      const document = source?.contentDocument;
      const regions = [];
      if (document) {
        for (const id of dirtyRegions) {
          const element = regionsWithId(document, id)[0];
          if (!element || (sent.has(id) && sent.get(id) === serialize(element))) continue;
          const file = fileOfRegion(id);
          const ids = fileRegionIds(document, file);
          regions.push({ file, index: ids.indexOf(id), count: ids.length, html: element.innerHTML, text: element.textContent.trim() });
        }
      }
      const data = [];
      for (const [original, value] of dataEdits) {
        const saved = sentData.has(original) ? sentData.get(original) : original;
        if (value !== saved) data.push([saved, value]);
      }
      return regions.length || data.length ? { regions, data, told: false } : null;
    }

    function applyLate(frame) {
      if (!lateEdits) return;
      const document = frame.contentDocument;
      const lost = [];
      lateEdits.regions.forEach((edit) => {
        const ids = fileRegionIds(document, edit.file);
        const id = ids.length === edit.count ? ids[edit.index] : null;
        if (!id) { lost.push(edit.text); return; }
        regionsWithId(document, id).forEach((region) => { region.innerHTML = edit.html; });
        dirtyRegions.add(id);
      });
      lateEdits.data.forEach(([original, value]) => dataEdits.set(original, value));
      lastFrame = lastFrame || frame;
      if (isDirty()) host.markDirty();
      if (lost.length && !lateEdits.told) {
        lateEdits.told = true;
        const clip = (text) => (text.length > 120 ? `${text.slice(0, 120)}…` : text);
        host.toast(`What you typed while saving couldn't be put back, because that part of the page changed shape: ${lost.map((text) => `"${clip(text)}"`).join(', ')}. Type it again.`, { stay: true });
      }
    }

    // What's unsaved, for autosave: each changed part with a hash of how it looked on load.
    function draft() {
      const source = lastFrame?.contentDocument ? lastFrame : frames()[0];
      if (!source) return null;
      const regions = [];
      for (const id of dirtyRegions) {
        const element = regionsWithId(source.contentDocument, id)[0];
        if (element && baseHashes.has(id)) regions.push({ id, base: baseHashes.get(id), html: element.innerHTML });
      }
      const data = Array.from(dataEdits).filter(([original, value]) => original !== value);
      return regions.length || data.length ? { regions, data } : null;
    }
    const baseHashes = new Map();

    // ---- Turning edit mode on for a preview ----

    function enable(frame) {
      const document = frame.contentDocument;
      if (!document) return;
      if (!document.getElementById('studio-wysiwyg-style')) {
        const style = document.createElement('style');
        style.id = 'studio-wysiwyg-style';
        style.textContent = STYLE;
        document.head.append(style);
      }
      document.documentElement.classList.add('studio-editing');
      // Made when the site builds (the self-updating contents): not typed in, not saved.
      document.querySelectorAll('[data-generated]').forEach((element) => { element.contentEditable = 'false'; });
      try { document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, false); } catch (_) {}
      document.querySelectorAll('details').forEach((details) => {
        if (!details.hasAttribute('data-studio-was-open')) details.setAttribute('data-studio-was-open', details.open ? '1' : '0');
        details.open = true;
      });
      editableRegions(document).forEach((region) => {
        region.contentEditable = 'true';
        region.spellcheck = true;
        if (!baseHashes.has(region.dataset.studioRegion)) baseHashes.set(region.dataset.studioRegion, hash(region.innerHTML));
        const key = regionKey(region);
        if (!loaded.has(key)) loaded.set(key, snapshot(region));
      });
      bind(frame);
      applyDraft(frame);
      applyLate(frame);
      markEmptyColumns(document);
      markEmptyCaptions(document);
      // Where undo starts from for each part.
      editableRegions(document).forEach((region) => {
        const key = regionKey(region);
        if (!committed.has(key)) committed.set(key, snapshot(region));
      });
      reportHistory();
      markDataText(frame);
      if (xray) setTimeout(() => drawXray(frame), 300);
    }

    function bind(frame) {
      const document = frame.contentDocument;
      if (boundDocuments.has(document)) return;
      boundDocuments.add(document);
      document.addEventListener('input', (event) => {
        markdownShortcut(frame, event);
        const region = event.target.closest?.('[data-studio-region][contenteditable="true"]');
        if (region) { markDirty(frame, region); return; }
        const data = event.target.closest?.('[data-studio-data]');
        if (data) {
          lastFrame = frame;
          dataEdits.set(data.dataset.studioData, data.textContent.trim());
          syncData(frame, data.dataset.studioData, data.textContent);
          host.markDirty();
        }
      });
      document.addEventListener('click', (event) => {
        const target = event.target;
        if (['studio-resize-handle', 'studio-space-handle'].includes(target.id) || target.classList?.contains('studio-col-handle')) return;
        // The click that ends a photo drag: the moved photo stays selected.
        if (suppressClick) { suppressClick = false; event.preventDefault(); return; }
        const editable = target.closest?.('[data-studio-region][contenteditable="true"], [data-studio-data]');
        if (target.closest?.('summary') && editable) event.preventDefault();
        if (target.closest?.('a') && editable) event.preventDefault();
        pickedBlock = null;
        updateCurrent(frame, target);
      }, true);
      document.addEventListener('keydown', (event) => {
        // Ctrl+S is Studio's (studio.js saveShortcut), in every preview.
        // Ctrl+Z undoes a step, Ctrl+Y or Ctrl+Shift+Z redoes one. Data text keeps the
        // browser's own undo, since it saves to a data file rather than the page.
        if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
          if (event.target.closest?.('[data-studio-data], [data-studio-field]') || !document.documentElement.classList.contains('studio-editing')) return;
          event.preventDefault();
          travel(!(event.key.toLowerCase() === 'y' || event.shiftKey));
          return;
        }
        // Moving the caret ends the step being typed.
        if (pending.size && /^(Arrow|Page|Home$|End$)/.test(event.key)) commit();
        // A key typed with a space selected writes a paragraph there, and the space lets go.
        if (spacePick && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) spacePick = null;
        // Ctrl+A selects the block you're in (a paragraph, heading, caption); again, everything.
        if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a') {
          const selection = frame.contentWindow.getSelection();
          const anchor = selection?.rangeCount ? selection.anchorNode : null;
          const at = anchor?.nodeType === 1 ? anchor : anchor?.parentElement;
          const region = at?.closest('[data-studio-region][contenteditable="true"]');
          const block = region ? at.closest(SELECT_BLOCKS) : null;
          if (!block || block === region || !region.contains(block)) return;
          const whole = document.createRange();
          whole.selectNodeContents(block);
          const range = selection.getRangeAt(0);
          // 0 and 2: START_TO_START and END_TO_END.
          const coversBlock = range.compareBoundaryPoints(0, whole) <= 0 && range.compareBoundaryPoints(2, whole) >= 0;
          if (coversBlock) return;
          event.preventDefault();
          selection.removeAllRanges();
          selection.addRange(whole);
          return;
        }
        if (event.key !== 'Enter' || event.shiftKey) return;
        const node = frame.contentWindow.getSelection()?.anchorNode;
        const element = node?.nodeType === 1 ? node : node?.parentElement;
        if (element?.closest('[data-studio-data]')) { event.preventDefault(); return; }
        // Markdown: "---" on its own line, then Enter, makes a divider; "```" a code block.
        const paragraph = element?.closest('p');
        const host = paragraph?.parentElement?.closest('[contenteditable="true"]');
        if (paragraph && host && paragraph !== host && /^```[\w-]*$/.test(paragraph.textContent.trim())) {
          event.preventDefault();
          const pre = document.createElement('pre');
          const code = document.createElement('code');
          code.append(document.createElement('br'));
          pre.append(code);
          paragraph.replaceWith(pre);
          frame.contentWindow.getSelection().collapse(code, 0);
          host.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        if (paragraph && host && paragraph !== host && paragraph.textContent.trim() === '---') {
          event.preventDefault();
          const rule = document.createElement('hr');
          const next = document.createElement('p');
          next.append(document.createElement('br'));
          const space = leadingSpace(paragraph)?.cloneNode();
          paragraph.replaceWith(...[rule, space, next].filter(Boolean));
          frame.contentWindow.getSelection().collapse(next, 0);
          host.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        const region = element?.closest('[data-studio-region][contenteditable="true"]');
        if (!region) return;
        const line = element.closest('summary, figcaption, .gallery-caption, dt, dd, td, th, label, button');
        if (line && region.contains(line)) { event.preventDefault(); if (!line.matches('summary')) document.execCommand('insertLineBreak'); return; }
        if (SINGLE_HOSTS.has(region.tagName) || element.closest('pre')) { event.preventDefault(); document.execCommand('insertLineBreak'); }
      });
      // Typing in the empty space between blocks (below a photo, after a note box) starts a
      // new paragraph there, instead of loose text in the box around them.
      document.addEventListener('beforeinput', (event) => {
        // Undo and Redo from the browser's menu go through Studio's steps too.
        if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
          if (event.target.closest?.('[data-studio-data], [data-studio-field]')) return;
          event.preventDefault();
          travel(event.inputType === 'historyUndo');
          return;
        }
        // Backspace or Delete with a photo or video selected removes it, with its frame and
        // caption; in its caption they edit the caption.
        const media = current.frame === frame && current.target?.matches?.(MEDIA) && current.target.isConnected ? current.target : null;
        if (media && event.inputType.startsWith('delete')) {
          const anchor = frame.contentWindow.getSelection()?.anchorNode;
          const at = anchor?.nodeType === 1 ? anchor : anchor?.parentElement;
          if (at && !at.closest('figcaption, .gallery-caption') && (at === media || at === media.parentElement)) {
            event.preventDefault();
            act('removeImage');
            return;
          }
        }
        // A selected space: typing writes a paragraph in it; Backspace or Delete sets it back
        // to the page's own spacing (and never deletes what's either side).
        const picked = current.frame === frame && spaceLive(current.space) ? current.space : null;
        if (picked && event.inputType.startsWith('delete')) {
          event.preventDefault();
          if (spaceSet(picked)) step(() => { writeSpace(picked, null, null); placeSpace(); host.renderContext(describe()); });
          return;
        }
        if (!['insertText', 'insertParagraph', 'insertLineBreak'].includes(event.inputType)) return;
        const selection = frame.contentWindow.getSelection();
        if (!selection?.rangeCount || (!selection.isCollapsed && !picked)) return;
        const gap = picked || gapAtCaret(selection);
        if (!gap) return;
        event.preventDefault();
        const paragraph = document.createElement('p');
        if (event.inputType === 'insertText' && event.data) paragraph.textContent = event.data;
        else paragraph.append(document.createElement('br'));
        placeAt(gap, paragraph);
        const range = document.createRange();
        if (paragraph.firstChild?.nodeType === 3) range.setStart(paragraph.firstChild, paragraph.firstChild.length);
        else range.setStart(paragraph, 0);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        markDirty(frame, gap.region);
        pickedBlock = null;
        updateCurrent(frame, paragraph);
      });
      frame.contentWindow.addEventListener('resize', () => placeLabel());
      // A click on a photo or video selects it. The browser would move the caret instead (for
      // a video, to the start of the page) and the block there would be selected. The caret
      // goes just after it, so Enter or typing starts a paragraph below it.
      document.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return;
        const media = event.target.closest?.(MEDIA);
        const region = media?.closest('[data-studio-region][contenteditable="true"]');
        if (!media || !region || media.closest('.studio-chip')) return;
        event.preventDefault();
        if (document.activeElement !== region) region.focus({ preventScroll: true });
        const range = document.createRange();
        range.setStartAfter(media);
        range.collapse(true);
        const selection = frame.contentWindow.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }, true);
      // Pressing in the space between two blocks selects that space (before the caret moves,
      // so the selection that follows already knows); anywhere else lets it go.
      document.addEventListener('pointerdown', (event) => {
        // A click ends the step being typed.
        commit();
        if (event.target.id !== 'studio-space-handle') spacePick = event.button === 0 ? spaceAt(document, event.clientX, event.clientY) : null;
      }, true);
      document.addEventListener('pointerdown', (event) => startPhotoDrag(frame, event));
      // Hovering a space outlines it, so it's clear it can be picked.
      let hoverQueued = false;
      document.addEventListener('pointermove', (event) => {
        if (hoverQueued || event.buttons) return;
        hoverQueued = true;
        frame.contentWindow.requestAnimationFrame(() => {
          hoverQueued = false;
          const editing = document.documentElement.classList.contains('studio-editing');
          showSpaceHover(document, editing ? spaceAt(document, event.clientX, event.clientY) : null);
        });
      });
      document.documentElement.addEventListener('pointerleave', () => showSpaceHover(document, null));
      // The browser's own image dragging would move the bare image out of its frame.
      document.addEventListener('dragstart', (event) => { if (event.target.closest?.('[data-studio-region] img, [data-studio-region] video, [data-studio-region] figure')) event.preventDefault(); });
      // Photo files dropped from the computer go in after the block they're dropped on.
      document.addEventListener('dragover', (event) => {
        if (Array.from(event.dataTransfer?.types || []).includes('Files') && event.target.closest?.('[data-studio-region][contenteditable="true"]')) event.preventDefault();
      });
      document.addEventListener('drop', (event) => {
        const files = Array.from(event.dataTransfer?.files || []).filter((file) => /^(image|video)\//.test(file.type));
        const region = event.target.closest?.('[data-studio-region][contenteditable="true"]');
        if (!files.length || !region) return;
        event.preventDefault();
        pickedBlock = null;
        updateCurrent(frame, event.target);
        insertPhotos(files, files.length > 1).catch((error) => host.toast(error.message));
      });
      frame.contentWindow.addEventListener('scroll', () => host.reposition?.(), { passive: true });
      document.addEventListener('paste', (event) => {
        const editable = event.target.closest?.('[data-studio-region][contenteditable="true"], [data-studio-field][contenteditable="true"], [data-studio-data]');
        if (!editable) return;
        // A pasted screenshot or photo is resized and saved like any other photo.
        const pastedImages = Array.from(event.clipboardData?.files || []).filter((file) => /^(image|video)\//.test(file.type));
        if (pastedImages.length && editable.matches('[data-studio-region]')) {
          event.preventDefault();
          updateCurrent(frame, event.target);
          insertPhotos(pastedImages, pastedImages.length > 1).catch((error) => host.toast(error.message));
          return;
        }
        event.preventDefault();
        const html = event.clipboardData.getData('text/html');
        const text = event.clipboardData.getData('text/plain');
        // Markdown, as plain text or from a code editor that copies it as styled lines.
        const plainHtml = !html || !/<(p|h[1-6]|ul|ol|li|strong|em|b|i|a|blockquote|pre|table)[\s>]/i.test(html);
        // A paste is a step of its own.
        step(() => {
          if (editable.matches('[data-studio-data]')) document.execCommand('insertText', false, text);
          else if (plainHtml && looksLikeMarkdown(text)) document.execCommand('insertHTML', false, cleanPaste(markdownToHtml(text), document));
          else if (!html) document.execCommand('insertText', false, text);
          else document.execCommand('insertHTML', false, cleanPaste(html, document));
        });
      });
      document.addEventListener('selectionchange', () => {
        const selection = frame.contentWindow.getSelection();
        if (!selection?.rangeCount) return;
        const node = selection.anchorNode;
        const element = node?.nodeType === 1 ? node : node?.parentElement;
        if (!element?.closest('[data-studio-region][contenteditable="true"], [data-studio-data]')) return;
        current.range = selection.getRangeAt(0).cloneRange();
        // Where the caret was before the next change, for undo to put it back.
        lastCaret = caretOf(frame);
        // The caret right beside a selected photo or video (where a click on it puts it) keeps
        // that photo selected.
        const besideMedia = current.target?.matches?.(MEDIA) && selection.isCollapsed && element === current.target.parentElement;
        if (current.frame !== frame || !current.target || (!current.target.contains(element) && !besideMedia)) updateCurrent(frame, element);
      });
    }

    // Markdown shortcuts while typing. At the start of a paragraph: "# ", "## ", "### "
    // (headings), "- " or "* " (list), "1. " (numbered list), "> " (quote). In text:
    // **bold** or __bold__, *italic*, `code`, [text](address).
    let transforming = false;
    function markdownShortcut(frame, event) {
      if (transforming || event.inputType !== 'insertText' || !event.data) return;
      const document = frame.contentDocument;
      const selection = frame.contentWindow.getSelection();
      if (!selection?.rangeCount || !selection.isCollapsed) return;
      const node = selection.anchorNode;
      if (node?.nodeType !== 3) return;
      const parent = node.parentElement;
      const editable = parent?.closest('[contenteditable="true"]');
      if (!editable || parent.closest('.studio-chip, code, pre, [data-studio-data]')) return;
      const offset = selection.anchorOffset;
      const before = node.data.slice(0, offset);
      transforming = true;
      try {
        const done = /^[\s ]$/.test(event.data)
          ? blockShortcut(document, selection, node, offset, before, editable) || spaceShortcut(document, selection, node, offset, before)
          : inlineShortcut(document, selection, node, offset, before, event.data);
        if (done) editable.dispatchEvent(new Event('input', { bubbles: true }));
      } finally {
        transforming = false;
      }
    }

    // Built with the DOM rather than execCommand: the browser ignores a formatting command
    // run while it's handling another one.
    function blockShortcut(document, selection, node, offset, before, editable) {
      const match = before.match(/^(#{1,4}|[-*+]|\d{1,3}[.)]|>)[\s ]$/);
      if (!match) return false;
      const block = node.parentElement.closest('p, h1, h2, h3, h4, h5, h6');
      if (!block || block === editable || !editable.contains(block) || block.closest('li, blockquote')) return false;
      // The marker has to be the first thing in the block.
      const lead = document.createRange();
      lead.setStart(block, 0);
      lead.setEnd(node, offset);
      if (lead.toString() !== before) return false;
      node.deleteData(0, offset);
      const marker = match[1];
      const make = (tag) => { const element = document.createElement(tag); element.append(...block.childNodes); return element; };
      let caretHost;
      if (marker.startsWith('#') || marker === '>') {
        caretHost = make(marker === '>' ? 'blockquote' : `h${marker.length}`);
        block.replaceWith(caretHost);
      } else {
        const tag = /^\d/.test(marker) ? 'OL' : 'UL';
        caretHost = make('li');
        const previous = block.previousElementSibling;
        // Right after a list of the same kind: becomes its next item.
        if (previous?.tagName === tag) { previous.append(caretHost); leadingSpace(block)?.remove(); block.remove(); }
        else {
          const list = document.createElement(tag.toLowerCase());
          // "3. " starts the numbering at 3.
          if (tag === 'OL' && parseInt(marker, 10) > 1) list.setAttribute('start', String(parseInt(marker, 10)));
          list.append(caretHost);
          block.replaceWith(list);
        }
      }
      if (!caretHost.textContent.length) { caretHost.replaceChildren(document.createElement('br')); selection.collapse(caretHost, 0); }
      else selection.collapse(node.isConnected && caretHost.contains(node) ? node : caretHost, 0);
      return true;
    }

    // Each rule: the pattern that ends at the caret, how many leading characters to keep
    // (a prefix group), and the element it becomes.
    const tagged = (tag, textGroup = 1) => (match, document) => { const element = document.createElement(tag); element.textContent = match[textGroup]; return element; };
    const INLINE_RULES = {
      // No _italic_ while typing: it would catch names like _DEBUG_ or snake_case.
      '*': [
        { pattern: /\*\*\*([^*\n]+?)\*\*\*$/, make: (match, document) => { const strong = document.createElement('strong'); strong.append(tagged('em')(match, document)); return strong; } },
        // Not after a third star: ***both*** waits for its last star.
        { pattern: /(^|[^*])\*\*([^*\n]+?)\*\*$/, prefix: true, make: tagged('strong', 2) },
        { pattern: /(^|[^*\w])\*([^*\s](?:[^*\n]*[^*\s])?)\*$/, prefix: true, make: tagged('em', 2) }
      ],
      '_': [{ pattern: /__([^_\n]+?)__$/, make: tagged('strong') }],
      '`': [{ pattern: /`([^`\n]+)`$/, make: tagged('code') }],
      '~': [
        { pattern: /~~([^~\n]+?)~~$/, make: tagged('del') },
        { pattern: /(^|[^~])~([^~\s]+)~$/, prefix: true, make: tagged('sub', 2) }
      ],
      '^': [{ pattern: /\^([^^\s]+)\^$/, make: tagged('sup') }],
      '=': [{ pattern: /==([^=\n]+?)==$/, make: tagged('mark') }],
      ')': [
        { pattern: /!\[([^\]\n]*)\]\(([^)\s]+)\)$/, make: (match, document) => { const image = document.createElement('img'); image.setAttribute('src', safeHref(match[2])); image.setAttribute('alt', match[1]); return image; } },
        { pattern: /\[([^\]\n]+)\]\(([^)\s]+)\)$/, make: (match, document) => { const link = tagged('a')(match, document); link.setAttribute('href', safeHref(match[2])); return link; } }
      ],
      // Inline HTML typed as text: <sup>2</sup>, <kbd>MODE</kbd>, <br>.
      '>': [
        { pattern: new RegExp(`<(${INLINE_HTML})>([^<\\n]+)</\\1>$`, 'i'), make: (match, document) => { const element = document.createElement(match[1].toLowerCase()); element.textContent = match[2]; return element; } },
        { pattern: /<br\s*\/?>$/i, make: (match, document) => document.createElement('br') }
      ]
    };

    function replaceBefore(document, selection, node, start, end, element, keepAfter = '') {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      range.deleteContents();
      range.insertNode(element);
      const spacer = document.createTextNode(keepAfter || CARET_SPACER);
      element.after(spacer);
      selection.collapse(spacer, spacer.length);
    }

    function inlineShortcut(document, selection, node, offset, before, typed) {
      for (const rule of INLINE_RULES[typed] || []) {
        const match = before.match(rule.pattern);
        if (!match) continue;
        replaceBefore(document, selection, node, match.index + (rule.prefix ? match[1].length : 0), offset, rule.make(match, document));
        return true;
      }
      return false;
    }

    // After a space: a typed web address becomes a link, and x^2 becomes x².
    function spaceShortcut(document, selection, node, offset, before) {
      if (node.parentElement.closest('a')) return false;
      // The browser needs a non-breaking space here to keep it while typing; saving turns
      // it back into a plain space (see plainSpaces).
      const space = ' ';
      const url = before.match(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])[\s ]$/);
      if (url) {
        const link = document.createElement('a');
        link.setAttribute('href', url[2]);
        link.textContent = url[2];
        replaceBefore(document, selection, node, url.index + url[1].length, offset, link, space);
        return true;
      }
      const power = before.match(/[\p{L}\p{N})]\^([\p{L}\p{N}.+-]+)[\s ]$/u);
      if (power) {
        const sup = document.createElement('sup');
        sup.textContent = power[1];
        replaceBefore(document, selection, node, offset - power[1].length - 2, offset, sup, space);
        return true;
      }
      return false;
    }

    // Text from a JSON data file: leaf elements outside any region whose whole text is
    // one data string, found exactly once.
    async function markDataText(frame) {
      const document = frame.contentDocument;
      const page = frame.contentWindow.location.pathname;
      const leaves = Array.from(document.querySelectorAll('main *')).filter((element) => !element.children.length
        && !element.closest('[data-studio-region], [data-studio-field], script, style, svg, button, select, option, textarea, noscript')
        && element.textContent.trim().length >= 3);
      const chips = Array.from(document.querySelectorAll('.studio-chip')).filter((chip) => chip.textContent.trim().length >= 3);
      const texts = [...new Set([...leaves, ...chips].map((element) => element.textContent.trim()))];
      if (!texts.length) return;
      if (!dataMatches.has(page)) {
        dataMatches.set(page, host.api('/api/wysiwyg/data-match', { method: 'POST', body: JSON.stringify({ texts }) })
          .then((result) => new Set(result.matches)).catch(() => new Set()));
      }
      const matches = await dataMatches.get(page);
      if (frame.contentDocument !== document) return;
      leaves.forEach((element) => {
        const text = element.textContent.trim();
        if (!matches.has(text)) return;
        element.dataset.studioData = text;
        element.contentEditable = 'plaintext-only';
        element.spellcheck = true;
        // A restored draft, or an edit made in another preview before this one loaded.
        if (dataEdits.has(text)) element.textContent = dataEdits.get(text);
      });
      chips.forEach((chip) => {
        const text = chip.textContent.trim();
        if (!matches.has(text)) return;
        chip.dataset.studioChipData = text;
        if (dataEdits.has(text)) chip.textContent = dataEdits.get(text);
      });
    }

    // ---- Keeping the four previews in step ----

    function scheduleSync(frame, region) {
      const id = region.dataset.studioRegion;
      clearTimeout(syncTimers.get(id));
      syncTimers.set(id, setTimeout(() => syncRegion(frame, id), 350));
    }

    function syncRegion(frame, id) {
      syncTimers.delete(id);
      const source = frame.contentDocument && regionsWithId(frame.contentDocument, id)[0];
      if (!source) return;
      frames().forEach((other) => {
        if (other === frame) return;
        regionsWithId(other.contentDocument, id).forEach((target) => {
          if (other.contentDocument.activeElement === target) return;
          target.innerHTML = source.innerHTML;
          target.querySelectorAll('.studio-block, .studio-picked').forEach((node) => node.classList.remove('studio-block', 'studio-picked'));
        });
      });
    }

    function flushSyncs() {
      for (const [id, timer] of syncTimers) {
        clearTimeout(timer);
        if (lastFrame) syncRegion(lastFrame, id);
      }
    }

    function syncData(frame, original, text) {
      frames().forEach((other) => {
        if (other === frame) return;
        other.contentDocument.querySelectorAll('[data-studio-data]').forEach((element) => {
          if (element.dataset.studioData === original && other.contentDocument.activeElement !== element) element.textContent = text;
        });
      });
    }

    // ---- What's selected: the block, a photo, a link or a code chip ----

    function blockFor(element, region) {
      for (let node = element; node && node !== region; node = node.parentElement) {
        if (node.nodeType === 1 && isBlock(node) && node.parentElement) return node;
      }
      return null;
    }

    // Where the caret is when it sits between blocks rather than in text: the box it's in
    // and the blocks either side. Text typed there becomes a new paragraph.
    function gapAtCaret(selection) {
      const node = selection.anchorNode;
      if (!node) return null;
      let container; let before; let after;
      if (node.nodeType === 3) {
        if (node.textContent.trim()) return null;
        container = node.parentElement; before = node.previousSibling; after = node.nextSibling;
      } else if (node.nodeType === 1) {
        container = node; before = node.childNodes[selection.anchorOffset - 1] || null; after = node.childNodes[selection.anchorOffset] || null;
      } else return null;
      const region = container?.closest('[data-studio-region][contenteditable="true"]');
      if (!region) return null;
      // Beside a photo in its frame (not in its caption): the new paragraph goes after the
      // photo, never inside it, and out of a photo row.
      if (container.tagName === 'FIGURE' && container !== region) {
        before = container; after = null; container = container.parentElement;
      }
      if (container !== region && container.closest(TEXT_HOSTS) && region.contains(container.closest(TEXT_HOSTS))) return null;
      if (!Array.from(container.children).some(isBlock)) return null;
      const element = (start, direction) => { let each = start; while (each && each.nodeType !== 1) each = each[direction]; return each; };
      before = element(before, 'previousSibling');
      after = element(after, 'nextSibling');
      while (container !== region && isLayoutBox(container)) { before = container; after = null; container = container.parentElement; }
      return { region, container, before, after };
    }

    function placeAt({ container, before, after }, node) {
      if (before) before.after(...[leadingSpace(before)?.cloneNode(), node].filter(Boolean));
      else if (after) after.before(...[node, leadingSpace(after)?.cloneNode()].filter(Boolean));
      else container.append(node);
    }

    // New blocks go after the selected one; out of photo rows and grids, and out of a list
    // unless it's a list item.
    function flowAnchor(block, region, html = '') {
      let anchor = block;
      const figure = anchor.parentElement?.closest('figure');
      if (figure && region.contains(figure) && figure !== region) anchor = figure;
      // The self-updating contents is one block: what's added goes after it, never inside.
      const contents = anchor.closest('nav.toc');
      if (contents && region.contains(contents) && contents !== region) anchor = contents;
      if (anchor.tagName === 'LI' && !/^\s*<li[\s>]/i.test(html)) anchor = anchor.parentElement;
      while (anchor.parentElement && anchor.parentElement !== region && region.contains(anchor.parentElement) && isLayoutBox(anchor.parentElement)) anchor = anchor.parentElement;
      return anchor === region ? block : anchor;
    }

    // The block just before the caret when the caret sits in a box's empty space.
    function blockNearCaret(frame, box) {
      const selection = frame.contentWindow.getSelection();
      if (!selection?.rangeCount || !selection.isCollapsed) return null;
      const gap = gapAtCaret(selection);
      if (!gap || !box.contains(gap.container)) return null;
      const near = gap.before || gap.after;
      return near && box.contains(near) && near !== box ? near : null;
    }

    // ---- The space between two blocks: click it to select it, then drag its handle or use
    // the slider in the bar. The size is the gap you see: from the last thing in the block
    // above to the first thing in the block below, through boxes with no border or background
    // of their own (a page header, the page body). It's saved on the block below as
    // --space-above, with --space-flush naming the side(s) whose box gives up its padding and
    // inner margin there; the site's CSS then makes the gap exactly that on every screen.
    let spacePick = null;
    const STACKED = new Set(['block', 'flow-root', 'list-item']);
    const OWN_EDGE = 'img, video, svg, iframe, canvas, hr, picture, table, input, textarea, select, button';
    const SPACE_VARS = /^--space-(above|flush)\s*:/;

    // A box whose edge you can see: a photo, a rule, or a box with a border or background.
    function hasOwnEdge(element, side) {
      if (element.matches(OWN_EDGE)) return true;
      const style = element.ownerDocument.defaultView.getComputedStyle(element);
      if (parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== 'none') return true;
      return !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor) || style.backgroundImage !== 'none' || style.boxShadow !== 'none';
    }

    const flowChildren = (element) => {
      const view = element.ownerDocument.defaultView;
      return Array.from(element.children).filter((child) => child.getClientRects().length && !child.id.startsWith('studio-')
        && !['absolute', 'fixed'].includes(view.getComputedStyle(child).position));
    };

    // Where you see a block start or end (side 'Top' or 'Bottom'): into boxes of stacked
    // blocks that have no edge of their own, down to text, a photo or a box you can see.
    // depth is how many boxes it went into.
    function visibleEdge(element, side) {
      const view = element.ownerDocument.defaultView;
      let node = element;
      for (let depth = 0; ; depth += 1) {
        const box = node.getBoundingClientRect();
        if (hasOwnEdge(node, side)) return { edge: box[side.toLowerCase()], depth };
        const style = view.getComputedStyle(node);
        const inset = parseFloat(style[`padding${side}`]) + parseFloat(style[`border${side}Width`]);
        const content = side === 'Top' ? box.top + inset : box.bottom - inset;
        const stacked = STACKED.has(style.display) || (style.display === 'grid' && style.gridTemplateColumns.trim().split(/\s+/).length === 1)
          || (style.display === 'flex' && style.flexDirection.startsWith('column'));
        const kids = flowChildren(node);
        const text = Array.from(node.childNodes).some((child) => child.nodeType === 3 && child.textContent.trim());
        if (depth >= 8 || !stacked || text || !kids.length || kids.some((child) => /^inline|^contents$/.test(view.getComputedStyle(child).display))) return { edge: content, depth };
        node = side === 'Top' ? kids[0] : kids[kids.length - 1];
      }
    }

    // The space under the pointer: between the visible edges of two blocks that stack, in the
    // innermost box where the pointer is between two of them.
    function spaceAt(document, x, y) {
      const hit = document.elementFromPoint(x, y);
      const region = hit?.closest?.('[data-studio-region][contenteditable="true"]');
      if (!region) return null;
      if (hit !== region && (hit.matches(TEXT_HOSTS) || hit.closest('figure, ul, ol, dl, table, pre, blockquote') && region.contains(hit.closest('figure, ul, ol, dl, table, pre, blockquote')))) return null;
      const view = document.defaultView;
      for (let box = hit; box; box = box === region ? null : box.parentElement) {
        if (!STACKED.has(view.getComputedStyle(box).display)) continue;
        const blocks = flowChildren(box).filter(isBlock);
        for (let index = 1; index < blocks.length; index += 1) {
          const above = blocks[index - 1].getBoundingClientRect();
          const below = blocks[index].getBoundingClientRect();
          if (y < above.top || y > below.bottom) continue;
          const top = visibleEdge(blocks[index - 1], 'Bottom').edge;
          const bottom = visibleEdge(blocks[index], 'Top').edge;
          if (bottom - top >= 3 && y >= top - 1 && y <= bottom + 1) return { region, container: box, before: blocks[index - 1], after: blocks[index] };
        }
      }
      return null;
    }

    const spaceLive = (space) => Boolean(space?.before.isConnected && space.after.isConnected && space.before.nextElementSibling === space.after);
    const spaceSize = (space) => visibleEdge(space.after, 'Top').edge - visibleEdge(space.before, 'Bottom').edge;
    const spaceSet = (space) => Boolean(styleVar(space.after, '--space-above'));

    // Runs measure() with the page's own spacing (no Studio space on the block below).
    function withoutSpace(space, measure) {
      const style = space.after.getAttribute('style');
      if (!style || !/--space-/.test(style)) return measure();
      const rest = style.split(';').map((part) => part.trim()).filter((part) => part && !SPACE_VARS.test(part));
      if (rest.length) space.after.setAttribute('style', rest.join('; '));
      else space.after.removeAttribute('style');
      try { return measure(); } finally { space.after.setAttribute('style', style); }
    }

    const naturalSpace = (space) => withoutSpace(space, () => spaceSize(space));

    // Which sides' boxes give up their padding and inner margin: a box with no edge of its
    // own, where what you see starts further in (padding, or a block inside it).
    function spaceFlush(space) {
      return withoutSpace(space, () => {
        // A margin of the first or last block inside passes out through the box's edge.
        const marginPassesThrough = (box, side) => {
          const view = box.ownerDocument.defaultView;
          const style = view.getComputedStyle(box);
          if (!STACKED.has(style.display) || parseFloat(style[`padding${side}`]) || parseFloat(style[`border${side}Width`])) return false;
          const kids = flowChildren(box);
          const child = side === 'Top' ? kids[0] : kids[kids.length - 1];
          return Boolean(child) && parseFloat(view.getComputedStyle(child)[`margin${side}`]) > 0;
        };
        const sides = [];
        const before = visibleEdge(space.before, 'Bottom').edge;
        const after = visibleEdge(space.after, 'Top').edge;
        if (!hasOwnEdge(space.before, 'Bottom') && (space.before.getBoundingClientRect().bottom - before > 0.5 || marginPassesThrough(space.before, 'Bottom'))) sides.push('before');
        if (!hasOwnEdge(space.after, 'Top') && (after - space.after.getBoundingClientRect().top > 0.5 || marginPassesThrough(space.after, 'Top'))) sides.push('after');
        return sides.length === 2 ? 'both' : sides[0] || null;
      });
    }

    function writeSpace(space, size, flush) {
      setStyleVar(space.after, '--space-above', size === null ? null : `${size}px`);
      setStyleVar(space.after, '--space-flush', size === null ? null : flush);
    }

    function spaceRect(space) {
      const above = space.before.getBoundingClientRect();
      const below = space.after.getBoundingClientRect();
      const left = Math.min(above.left, below.left);
      return { left, width: Math.max(above.right, below.right) - left, top: visibleEdge(space.before, 'Bottom').edge, bottom: visibleEdge(space.after, 'Top').edge };
    }

    function showSpaceHover(document, space) {
      let band = document.getElementById('studio-space-hover');
      const selected = current.space && space && current.space.after === space.after;
      if (!space || selected) { band?.remove(); return; }
      if (!band) { band = document.createElement('div'); band.id = 'studio-space-hover'; document.body.append(band); }
      const view = document.defaultView;
      const rect = spaceRect(space);
      Object.assign(band.style, { left: `${rect.left + view.scrollX}px`, top: `${rect.top + view.scrollY}px`, width: `${rect.width}px`, height: `${rect.bottom - rect.top}px` });
    }

    function placeSpace() {
      const document = current.frame?.contentDocument;
      if (!document) return;
      let band = document.getElementById('studio-space');
      let handle = document.getElementById('studio-space-handle');
      if (!spaceLive(current.space)) { band?.remove(); handle?.remove(); return; }
      if (!band) {
        band = document.createElement('div');
        band.id = 'studio-space';
        band.append(document.createElement('span'));
        document.body.append(band);
      }
      if (!handle) {
        handle = document.createElement('div');
        handle.id = 'studio-space-handle';
        handle.title = 'Drag to change the space';
        handle.addEventListener('mousedown', (event) => event.preventDefault());
        handle.addEventListener('pointerdown', (event) => startSpaceDrag(event, handle));
        document.body.append(handle);
      }
      document.getElementById('studio-space-hover')?.remove();
      const view = document.defaultView;
      const rect = spaceRect(current.space);
      const size = Math.max(0, rect.bottom - rect.top);
      Object.assign(band.style, { left: `${rect.left + view.scrollX}px`, top: `${rect.top + view.scrollY}px`, width: `${rect.width}px`, height: `${size}px` });
      band.firstChild.textContent = `Space · ${Math.round(size)} px`;
      Object.assign(handle.style, { left: `${rect.left + view.scrollX}px`, top: `${rect.bottom + view.scrollY}px`, width: `${rect.width}px` });
    }

    // Sets the space you see, in px. Within 3 px of the page's own gap it goes back to that,
    // so the page keeps one rhythm unless a space really differs. Anything deeper inside
    // the boxes that still adds to the gap is taken off the margin.
    function setSpace(value, natural = naturalSpace(current.space), flush = spaceFlush(current.space)) {
      const space = current.space;
      if (!spaceLive(space)) return;
      const size = Math.max(0, Math.min(400, Math.round(Number(value) || 0)));
      if (Math.abs(size - natural) <= 3) writeSpace(space, null, null);
      else {
        writeSpace(space, size, flush);
        const extra = Math.round(spaceSize(space) - size);
        if (extra >= 1) writeSpace(space, Math.max(0, size - extra), flush);
      }
      placeSpace();
      host.spaceSize?.(Math.round(spaceSize(space)));
    }

    function startSpaceDrag(event, handle) {
      const space = current.space;
      if (!spaceLive(space)) return;
      event.preventDefault();
      event.stopPropagation();
      handle.setPointerCapture(event.pointerId);
      const startY = event.clientY;
      const start = spaceSize(space);
      const natural = naturalSpace(space);
      const flush = spaceFlush(space);
      beginGesture();
      const move = (moveEvent) => setSpace(start + moveEvent.clientY - startY, natural, flush);
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        handle.removeEventListener('pointermove', move);
        endGesture();
        host.renderContext(describe());
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end, { once: true });
      handle.addEventListener('lostpointercapture', end, { once: true });
    }

    // ---- Captions: a photo's own (figcaption), or one under a whole row of photos
    // (p.gallery-caption after the row, in the gallery). An empty one shows "Write a caption"
    // while editing and isn't saved.
    const CAPTIONS = 'figcaption, .gallery-caption';
    const isEmptyText = (element) => !element.textContent.replace(/[\s​ ]+/g, '') && !element.querySelector('img, video, .studio-chip');
    const rowCaptionOf = (row) => (row?.nextElementSibling?.matches('.gallery-caption') ? row.nextElementSibling : null);

    function markEmptyCaptions(document) {
      document.querySelectorAll('[data-studio-region][contenteditable="true"]').forEach((region) => {
        region.querySelectorAll(CAPTIONS).forEach((caption) => caption.classList.toggle('studio-empty-caption', isEmptyText(caption)));
      });
    }

    // Puts the caret at the start of an element and selects what it's in.
    function caretInto(element) {
      const window = current.frame.contentWindow;
      window.focus();
      current.region.focus({ preventScroll: true });
      const range = element.ownerDocument.createRange();
      range.selectNodeContents(element);
      range.collapse(true);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      current.range = range.cloneRange();
      spacePick = null;
      pickedBlock = null;
      updateCurrent(current.frame, element);
    }

    function toggleCaption(image) {
      const figure = image.closest('figure');
      if (!figure || !current.region.contains(figure) || figure.querySelectorAll(MEDIA).length !== 1) {
        host.toast('Drag the photo onto its own line first; then it can have a caption.');
        return;
      }
      const existing = figure.querySelector(':scope > figcaption');
      if (existing) { existing.remove(); changed(); updateCurrent(current.frame, image); return; }
      const caption = image.ownerDocument.createElement('figcaption');
      caption.append(image.ownerDocument.createElement('br'));
      figure.append(caption);
      changed();
      caretInto(caption);
    }

    function toggleRowCaption(image) {
      const row = image.closest(ROW);
      if (!row || !current.region.contains(row)) return;
      const existing = rowCaptionOf(row);
      if (existing) { leadingSpace(existing)?.remove(); existing.remove(); changed(); updateCurrent(current.frame, image); return; }
      const caption = image.ownerDocument.createElement('p');
      caption.className = 'gallery-caption';
      caption.append(image.ownerDocument.createElement('br'));
      row.after(...[leadingSpace(row)?.cloneNode(), caption].filter(Boolean));
      changed();
      caretInto(caption);
    }

    // ---- Photo width: --w on the figure (a share of the column), dragged on the page from
    // the photo's corner or set with the slider in the bar. A photo in a row follows the row.
    function sizedElement() {
      const image = current.target?.matches?.(MEDIA) ? current.target : null;
      if (!image || !current.region) return null;
      const figure = image.closest('figure');
      const element = figure && current.region.contains(figure) && figure.querySelectorAll(MEDIA).length === 1 ? figure : image;
      return element.closest('.gallery-row, .bcv2-gallery-row') ? null : element;
    }

    function styleVar(element, name) {
      const match = (element.getAttribute('style') || '').match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`));
      return match ? match[1].trim() : null;
    }

    function setStyleVar(element, name, value) {
      const parts = (element.getAttribute('style') || '').split(';').map((part) => part.trim()).filter((part) => part && !part.startsWith(`${name}:`) && !part.startsWith(`${name} :`));
      if (value !== null) parts.push(`${name}: ${value}`);
      setAttribute(element, 'style', parts.length ? parts.join('; ') : null);
    }

    const ALIGN = ['left', 'center', 'right'];
    const alignOf = (element) => ALIGN.find((side) => element.classList.contains(`inline-figure--${side}`)) || null;

    function setAlign(element, side) {
      const names = Array.from(element.classList).filter((name) => !ALIGN.some((each) => name === `inline-figure--${each}`));
      if (side) names.push(`inline-figure--${side}`);
      setAttribute(element, 'class', names.filter((name) => !name.startsWith('studio-')).join(' ') || null);
      if (current.block === element) element.classList.add('studio-block');
    }

    function setPhotoWidth(percent) {
      const element = sizedElement();
      if (!element) return;
      const value = Math.max(15, Math.min(100, Math.round(Number(percent) / 5) * 5));
      // A figure without the site's photo style gets it: full column, no side margins, and
      // the image always keeps its ratio.
      if (element.tagName === 'FIGURE' && !element.matches('.inline-figure, .bcv2-figure')) {
        setAttribute(element, 'class', [...Array.from(element.classList).filter((name) => !name.startsWith('studio-')), 'inline-figure'].join(' '));
        if (current.block === element) element.classList.add('studio-block');
      }
      setStyleVar(element, '--w', value >= 100 ? null : `${value}%`);
      // Full width has nothing to align: left or right would only shift it off centre.
      if (value >= 100) { if (alignOf(element)) setAlign(element, null); }
      else if (!alignOf(element)) setAlign(element, 'center');
      placeHandle();
      placeLabel();
    }

    function placeHandle() {
      const document = current.frame?.contentDocument;
      if (!document) return;
      let handle = document.getElementById('studio-resize-handle');
      const element = sizedElement();
      if (!element || !element.isConnected) { handle?.remove(); return; }
      if (!handle) {
        handle = document.createElement('div');
        handle.id = 'studio-resize-handle';
        handle.title = 'Drag to resize the photo';
        handle.addEventListener('mousedown', (event) => event.preventDefault());
        handle.addEventListener('pointerdown', (event) => startResize(event, handle));
        document.body.append(handle);
      }
      const box = (element.querySelector(MEDIA) || element).getBoundingClientRect();
      const view = document.defaultView;
      handle.style.left = `${box.right + view.scrollX}px`;
      handle.style.top = `${box.bottom + view.scrollY}px`;
    }

    function startResize(event, handle) {
      const element = sizedElement();
      if (!element) return;
      event.preventDefault();
      event.stopPropagation();
      const view = handle.ownerDocument.defaultView;
      const parent = element.parentElement;
      const style = view.getComputedStyle(parent);
      const column = parent.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const box = element.getBoundingClientRect();
      const side = alignOf(element) || (styleVar(element, '--w') ? 'center' : 'left');
      handle.setPointerCapture(event.pointerId);
      beginGesture();
      const move = (moveEvent) => {
        // A centred photo grows from both sides, so the corner moves half as far.
        const width = side === 'center' ? 2 * (moveEvent.clientX - (box.left + box.width / 2))
          : side === 'right' ? box.right - box.left + (moveEvent.clientX - box.right) : moveEvent.clientX - box.left;
        const percent = (width / column) * 100;
        setPhotoWidth(percent > 95 ? 100 : percent);
        host.photoWidth?.(Number((styleVar(element, '--w') || '100%').replace('%', '')));
      };
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        handle.removeEventListener('pointermove', move);
        endGesture();
        host.renderContext(describe());
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end, { once: true });
      handle.addEventListener('lostpointercapture', end, { once: true });
    }

    function placeLabel() {
      placeHandle();
      placeSpace();
      if (!columnDrag) placeColumnHandles();
      scheduleXray();
      frames().forEach((frame) => { markEmptyCaptions(frame.contentDocument); markEmptyColumns(frame.contentDocument); });
      const block = current.block;
      const document = current.frame?.contentDocument;
      if (!document) return;
      let label = document.getElementById('studio-block-label');
      if (!block || !block.isConnected) { label?.remove(); return; }
      if (!label) {
        label = document.createElement('div');
        label.id = 'studio-block-label';
        document.body.append(label);
      }
      label.textContent = nameOf(block);
      const box = block.getBoundingClientRect();
      const view = document.defaultView;
      const top = box.top + view.scrollY - label.offsetHeight - 4;
      label.style.top = `${Math.max(view.scrollY + 2, top)}px`;
      label.style.left = `${Math.max(2, box.left + view.scrollX - 4)}px`;
    }

    function updateCurrent(frame, element) {
      const region = element?.closest?.('[data-studio-region][contenteditable="true"]') || null;
      const data = element?.closest?.('[data-studio-data]') || null;
      frames().forEach((each) => {
        each.contentDocument.querySelectorAll('.studio-block, .studio-picked, .studio-crumb-hover').forEach((node) => node.classList.remove('studio-block', 'studio-picked', 'studio-crumb-hover'));
        if (each !== frame) ['studio-block-label', 'studio-resize-handle', 'studio-space', 'studio-space-handle'].forEach((id) => each.contentDocument.getElementById(id)?.remove());
      });
      const target = element?.closest?.('.studio-chip') || element?.closest?.(MEDIA) || element?.closest?.('a') || null;
      // A picked space is what's selected, rather than the block beside it.
      const space = region && spacePick?.region === region && spaceLive(spacePick) ? spacePick : null;
      let block = region && !space ? (pickedBlock || blockFor(element, region)) : null;
      // Clicked in a box's empty space (below the photos, say): the block next to the caret.
      if (region && !pickedBlock && !space) {
        const box = block || region;
        if (!box.matches(TEXT_HOSTS)) block = blockNearCaret(frame, box) || block;
      }
      current = { frame, region, data, block, space, target: region && target && region.contains(target) ? target : null, range: current.range };
      // Picking a box further out keeps the path below it, so you can step back in.
      if (!(pickedBlock && currentPath.includes(pickedBlock) && currentPath.every((node) => node.isConnected))) {
        currentPath = [];
        for (let node = block; node && node !== region; node = node.parentElement) {
          if (node === block || isBlock(node)) currentPath.unshift(node);
        }
      }
      current.block?.classList.add('studio-block');
      if (current.target && (current.target.matches('img, video, .studio-chip'))) current.target.classList.add('studio-picked');
      placeLabel();
      host.renderContext(describe());
    }

    function describe() {
      const { region, block, target, data } = current;
      if (data) return { kind: 'data', file: 'a data file' };
      if (!region) return { kind: 'none' };
      const info = {
        kind: 'region',
        file: fileOf(region),
        single: SINGLE_HOSTS.has(region.tagName) || (!block && !spaceLive(current.space)),
        regionName: nameOf(region),
        block: block ? nameOf(block) : null,
        path: currentPath.map((node) => nameOf(node)),
        pathIndex: currentPath.indexOf(block),
        addAfter: block ? nameOf(flowAnchor(block, region)) : null,
        canMoveUp: canMove(block, true),
        canMoveDown: canMove(block, false),
        bcv2: fileOf(region).startsWith('src/bcv2/index.njk'),
        bcv2Any: fileOf(region).startsWith('src/bcv2/')
      };
      const columns = columnsOf(block) || columnsOf(target);
      if (columns) info.columns = { count: columnList(columns).length };
      // A block in a column, or a whole column: ← and → move it to the next column.
      const column = block?.matches(COLUMN) ? (block.parentElement?.matches('.columns') ? block : null) : columnOf(block);
      if (column && !block.matches('.studio-empty-block')) {
        const list = columnList(column.parentElement);
        info.column = { index: list.indexOf(column), count: list.length, whole: block === column };
      }
      if (spaceLive(current.space)) {
        info.space = { size: Math.round(spaceSize(current.space)), natural: Math.round(naturalSpace(current.space)), set: spaceSet(current.space), below: nameOf(current.space.after) };
      }
      if (target?.matches(MEDIA)) {
        const sized = sizedElement();
        const figure = target.closest('figure');
        const row = target.closest(ROW);
        info.image = {
          src: mediaSrc(target),
          video: target.tagName === 'VIDEO',
          alt: target.getAttribute(target.tagName === 'VIDEO' ? 'aria-label' : 'alt') || '',
          sizable: Boolean(sized),
          width: sized ? Number((styleVar(sized, '--w') || '100%').replace('%', '')) || 100 : 100,
          align: sized ? alignOf(sized) : null,
          caption: Boolean(figure?.querySelector(':scope > figcaption')),
          row: Boolean(row && region.contains(row)),
          rowCaption: Boolean(rowCaptionOf(row))
        };
      } else if (target?.matches('.studio-chip')) {
        info.chip = { source: decode(target.dataset.studioExpr), text: target.textContent.trim(), data: Boolean(target.dataset.studioChipData) };
      } else if (target?.matches('a')) {
        const sourceTag = target.dataset.studioOpen ? decode(target.dataset.studioOpen) : null;
        info.link = { href: sourceTag ? attributeInTag(sourceTag, 'href') || '' : target.getAttribute('href') || '' };
      }
      return info;
    }

    // ---- Changes made from Studio's toolbar ----

    function restoreSelection() {
      if (!current.frame?.contentDocument || !current.range) return null;
      const selection = current.frame.contentWindow.getSelection();
      selection.removeAllRanges();
      selection.addRange(current.range);
      return current.frame.contentDocument;
    }

    function hasSelection() {
      return Boolean(current.region && current.range);
    }

    function changed() {
      if (current.region) markDirty(current.frame, current.region);
    }

    function setAttribute(element, name, value) {
      if (value === null) element.removeAttribute(name);
      else element.setAttribute(name, value);
      if (element.dataset.studioOpen) element.dataset.studioOpen = encode(setAttributeInTag(decode(element.dataset.studioOpen), name, value));
      changed();
    }

    // The whitespace before an element: its line break and indentation in the template.
    const leadingSpace = (element) => (element.previousSibling?.nodeType === 3 && !element.previousSibling.textContent.trim() ? element.previousSibling : null);

    // Swaps two elements and leaves the whitespace between them where it was, so the
    // template keeps its line breaks and indentation.
    function swap(first, second) {
      const marker = first.ownerDocument.createComment('');
      second.replaceWith(marker);
      first.replaceWith(second);
      marker.replaceWith(first);
    }

    // ---- Columns: an empty column keeps an empty paragraph to type in (marked "Empty
    // column…" while editing, not saved), and blocks move into, out of and between columns.
    const COLUMN = '.column';

    function markEmptyColumns(document) {
      const selection = document.defaultView?.getSelection();
      const caret = selection?.rangeCount ? selection.anchorNode : null;
      // Something there besides empty paragraphs.
      const hasContent = (element) => element.tagName !== 'P' || !isEmptyText(element);
      document.querySelectorAll('[data-studio-region][contenteditable="true"]').forEach((region) => {
        region.querySelectorAll('.studio-empty-block').forEach((block) => {
          const column = block.parentElement;
          if (column?.matches(COLUMN) && column.children.length === 1 && isEmptyText(block)) return;
          block.classList.remove('studio-empty-block');
          if (!block.classList.length) block.removeAttribute('class');
          // The empty line goes once the column has something else in it.
          if (isEmptyText(block) && !(caret && block.contains(caret)) && column?.matches(COLUMN)
            && Array.from(column.children).some((each) => each !== block && hasContent(each))) {
            leadingSpace(block)?.remove();
            block.remove();
          }
        });
        region.querySelectorAll(COLUMN).forEach((column) => {
          const kids = column.children;
          if (!kids.length && !column.textContent.trim()) {
            const paragraph = document.createElement('p');
            paragraph.className = 'studio-empty-block';
            paragraph.append(document.createElement('br'));
            column.append(paragraph);
          } else if (kids.length === 1 && kids[0].tagName === 'P' && isEmptyText(kids[0])) kids[0].classList.add('studio-empty-block');
        });
      });
    }

    // The column a block sits in, when the columns are inside the part being edited.
    function columnOf(block) {
      const column = block?.parentElement;
      const columns = column?.parentElement;
      return column?.matches(COLUMN) && columns?.matches('.columns') && current.region?.contains(columns) && columns !== current.region ? column : null;
    }

    function canMove(block, up) {
      if (!block || block.matches('.studio-empty-block, .column')) return false;
      return Boolean(up ? block.previousElementSibling : block.nextElementSibling) || Boolean(columnOf(block));
    }

    // Puts a block in a column, at a place among its blocks (Infinity: at the end). The
    // column's empty line goes.
    function putInColumn(block, column, index) {
      leadingSpace(block)?.remove();
      block.remove();
      column.querySelectorAll(':scope > .studio-empty-block').forEach((each) => { leadingSpace(each)?.remove(); each.remove(); });
      const kids = Array.from(column.children);
      const at = Math.max(0, Math.min(index, kids.length));
      placeAt({ container: column, before: kids[at - 1] || null, after: kids[at] || null }, block);
    }

    // ↑ and ↓ move a block past the one next to it. Columns read left to right, so a block
    // goes through them in turn: down from above the columns to the top of the first, from
    // the end of one column to the top of the next, and out below the last; up the other way.
    function moveBlock(block, up) {
      const neighbour = up ? block.previousElementSibling : block.nextElementSibling;
      if (neighbour?.matches('.columns') && current.region.contains(neighbour)) {
        const list = columnList(neighbour);
        const column = up ? list.at(-1) : list[0];
        if (column) { putInColumn(block, column, up ? Infinity : 0); return true; }
      }
      if (neighbour) { if (up) swap(neighbour, block); else swap(block, neighbour); return true; }
      const column = columnOf(block);
      if (!column) return false;
      const columns = column.parentElement;
      const list = columnList(columns);
      const next = list[list.indexOf(column) + (up ? -1 : 1)];
      if (next) { putInColumn(block, next, up ? Infinity : 0); return true; }
      leadingSpace(block)?.remove();
      block.remove();
      if (up) columns.before(...[block, leadingSpace(columns)?.cloneNode()].filter(Boolean));
      else columns.after(...[leadingSpace(columns)?.cloneNode(), block].filter(Boolean));
      return true;
    }

    // ← and → move a block to the column beside, at the same place (the second block stays
    // second). A whole column swaps with the one beside it and keeps its width.
    function moveToColumn(block, offset) {
      if (block.matches(COLUMN)) {
        const columns = block.parentElement;
        if (!columns?.matches('.columns') || !current.region.contains(columns)) return false;
        const list = columnList(columns);
        const index = list.indexOf(block);
        const other = list[index + offset];
        if (!other) return false;
        if (offset < 0) swap(other, block); else swap(block, other);
        const widths = (styleVar(columns, '--cols') || '').split(/\s+/).filter(Boolean);
        if (widths.length === list.length) {
          [widths[index], widths[index + offset]] = [widths[index + offset], widths[index]];
          setStyleVar(columns, '--cols', widths.join(' '));
        }
        return true;
      }
      const column = columnOf(block);
      if (!column) return false;
      const list = columnList(column.parentElement);
      const other = list[list.indexOf(column) + offset];
      if (!other) return false;
      putInColumn(block, other, Array.from(column.children).indexOf(block));
      return true;
    }

    // Each action from the bar is one step for undo. The sliders and text boxes change as
    // you drag or type, so they make one step at each pause instead.
    const LIVE_ACTIONS = new Set(['photoWidth', 'space', 'alt', 'href', 'chipText', 'openLink']);
    function act(action, value) {
      if (LIVE_ACTIONS.has(action) || action.startsWith('pick-')) return runAction(action, value);
      return step(() => runAction(action, value));
    }

    function runAction(action, value) {
      const { region, block, target } = current;
      if (!region) return;
      if (action === 'up' || action === 'down' || action === 'colPrev' || action === 'colNext') {
        const moved = block && (action === 'up' || action === 'down' ? canMove(block, action === 'up') && moveBlock(block, action === 'up') : moveToColumn(block, action === 'colPrev' ? -1 : 1));
        if (!moved) return;
        pickedBlock = null;
        changed();
        updateCurrent(current.frame, block);
        const box = block.getBoundingClientRect();
        if (box.bottom < 0 || box.top > current.frame.contentWindow.innerHeight) block.scrollIntoView({ block: 'center' });
        return;
      }
      if (action === 'duplicate' && block) block.after(...[leadingSpace(block)?.cloneNode(), block.cloneNode(true)].filter(Boolean));
      else if (action === 'delete' && block) { leadingSpace(block)?.remove(); block.remove(); current.block = null; }
      else if (action === 'space') { setSpace(value); return; }
      else if (action === 'spaceDefault' && spaceLive(current.space)) {
        writeSpace(current.space, null, null);
        placeSpace();
        host.renderContext(describe());
        return;
      }
      else if (action === 'caption' && target?.matches(MEDIA)) { toggleCaption(target); return; }
      else if (action === 'rowCaption' && target?.matches(MEDIA)) { toggleRowCaption(target); return; }
      else if (action.startsWith('pick-')) {
        spacePick = null;
        const node = currentPath[Number(action.slice(5))];
        if (node?.isConnected) { pickedBlock = node; updateCurrent(current.frame, node); }
        return;
      }
      else if (action === 'alt' && target?.matches(MEDIA)) { setAttribute(target, target.tagName === 'VIDEO' ? 'aria-label' : 'alt', value); return; }
      else if (action === 'photoWidth') { setPhotoWidth(value); return; }
      else if (action === 'fullWidth') { setPhotoWidth(100); updateCurrent(current.frame, target); return; }
      else if (action.startsWith('cols-')) { columnsAction(action); return; }
      else if (action.startsWith('align-') && sizedElement()) {
        setAlign(sizedElement(), action.slice(6));
        updateCurrent(current.frame, target);
        return;
      }
      else if (action === 'removeImage' && target?.matches(MEDIA)) {
        const figure = target.closest('figure');
        const row = target.closest(ROW);
        const gone = figure && region.contains(figure) && figure.querySelectorAll(MEDIA).length === 1 ? figure : target;
        leadingSpace(gone)?.remove();
        gone.remove();
        // A row left with one photo goes back to a single photo, as when one is dragged out.
        tidyRow(row);
        current.block = null;
        current.target = null;
      } else if (action === 'href' && target?.matches('a')) { setAttribute(target, 'href', value); return; }
      else if (action === 'unlink' && target?.matches('a')) target.replaceWith(...target.childNodes);
      else if (action === 'openLink' && target?.matches('a')) { window.open(new URL(target.getAttribute('href'), current.frame.contentWindow.location.href), '_blank', 'noopener'); return; }
      else if (action === 'removeChip' && target?.matches('.studio-chip')) target.remove();
      else if (action === 'chipText' && target?.matches('.studio-chip') && target.dataset.studioChipData) {
        const original = target.dataset.studioChipData;
        dataEdits.set(original, value);
        frames().forEach((frame) => frame.contentDocument.querySelectorAll('.studio-chip').forEach((chip) => {
          if (chip.dataset.studioChipData === original) chip.textContent = value;
        }));
        lastFrame = current.frame;
        host.markDirty();
        return;
      } else return;
      changed();
      updateCurrent(current.frame, current.block || region);
    }

    // Hovering a name in the path outlines that box on the page.
    function hoverPath(index) {
      current.frame?.contentDocument?.querySelectorAll('.studio-crumb-hover').forEach((node) => node.classList.remove('studio-crumb-hover'));
      const node = index === null ? null : currentPath[index];
      if (node?.isConnected && node !== current.block) node.classList.add('studio-crumb-hover');
    }

    // Puts new HTML after the current block, or at the cursor when there's no block,
    // then selects its first text so typing replaces the placeholder.
    function insertBlock(html) {
      const { region, block } = current;
      if (!region) { host.toast('Click where it goes on the page first.'); return; }
      const document = region.ownerDocument;
      const holder = document.createElement('div');
      holder.innerHTML = html.trim();
      const nodes = Array.from(holder.childNodes);
      // With no block chosen, a caret inside a photo or its caption still means "after the
      // photo": new content never goes inside another photo.
      const caretNode = current.range?.startContainer;
      const caretFigure = (caretNode?.nodeType === 1 ? caretNode : caretNode?.parentElement)?.closest?.('figure');
      const chosen = block && block !== region ? block : (caretFigure && region.contains(caretFigure) && caretFigure !== region ? caretFigure : null);
      const anchor = chosen ? flowAnchor(chosen, region, html) : null;
      if (anchor) anchor.after(...[leadingSpace(anchor)?.cloneNode(), ...nodes].filter(Boolean));
      else if (restoreSelection()) { document.execCommand('insertHTML', false, html); changed(); return; }
      else region.append(...nodes);
      changed();
      const first = nodes.find((node) => node.nodeType === 1);
      const walker = first && document.createTreeWalker(first, NodeFilter.SHOW_TEXT);
      const text = walker?.nextNode();
      if (text) {
        const range = document.createRange();
        range.selectNodeContents(text);
        const selection = current.frame.contentWindow.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        region.focus();
      }
      updateCurrent(current.frame, first || region);
      return first;
    }

    function insertInline(html) {
      if (!restoreSelection()) { host.toast('Click where it goes in the text first.'); return; }
      current.frame.contentDocument.execCommand('insertHTML', false, html);
      changed();
    }

    function keyChip(label) {
      const source = `{{ key("${String(label).replace(/["\\]/g, '')}") }}`;
      return `<span class="studio-chip" contenteditable="false" data-studio-expr="${encode(source)}"><span class="bcv2-key">${escapeHtml(label)}</span></span>`;
    }

    // Whole-element actions for a region that is one element (one paragraph, one heading).
    async function blockAction(type) {
      const region = current.region;
      if (!region?.dataset.studioOuter) return;
      if (isDirty() || host.isDirty()) { host.toast('Save your changes first, then add or remove whole blocks.'); return; }
      const [file] = region.dataset.studioRegion.split(':');
      const html = { LI: '<li>New item</li>' }[region.tagName] || '<p>New paragraph</p>';
      host.setState('Saving and rebuilding…', 'busy');
      try {
        await host.api('/api/wysiwyg/op', { method: 'POST', body: JSON.stringify({ outer: `${file}:${region.dataset.studioOuter}`, type, html }) });
        // The template changed outside the page's steps, so they no longer fit it.
        clearHistory();
        host.reloadPreviews();
        host.toast({ remove: 'Removed.', duplicate: 'Duplicated.', insertAfter: 'Added. Click it to write.' }[type]);
      } catch (error) {
        host.setState('Not saved', 'bad');
        host.toast(error.message);
      }
    }

    // ---- Dragging photos ----
    // Drop a photo on another photo's left or right side to sit beside it: they become a
    // photo row, whose photos share one height (--ar, each photo's width / height), so the
    // row always fills the column. Drop it above or below any block to stand on its own at
    // full column width. A row left with one photo turns back into a single photo.
    const ROW = '.gallery-row, .bcv2-gallery-row';
    const GALLERY = '.gallery, .bcv2-gallery';
    let suppressClick = false;
    let cancelPhotoDrag = null;

    const photoItem = (image) => {
      const figure = image.closest('figure');
      return figure && figure.querySelectorAll(MEDIA).length === 1 ? figure : image;
    };
    const shapeOf = (image) => (Number(image.getAttribute('width')) || image.naturalWidth || image.videoWidth || 1) / (Number(image.getAttribute('height')) || image.naturalHeight || image.videoHeight || 1);
    const ownClasses = (element) => Array.from(element.classList).filter((name) => !name.startsWith('studio-'));

    function wrapInFigure(image) {
      const figure = image.ownerDocument.createElement('figure');
      if (image.parentNode) image.replaceWith(figure);
      figure.append(image);
      return figure;
    }

    // The sizes hint tells browsers how wide the photo shows, so they pick the right file.
    const ROW_SIZES = '(max-width: 600px) calc(100vw - 40px), 410px';
    const TALL_SIZES = '(max-width: 460px) calc(100vw - 40px), 420px';
    const COLUMN_SIZES = '(max-width: 730px) calc(100vw - 40px), 690px';
    function setSizes(figure, sizes) {
      const image = figure.querySelector('img');
      if (image?.hasAttribute('srcset') && image.getAttribute('sizes') !== sizes) setAttribute(image, 'sizes', sizes);
    }

    function asRowPhoto(item) {
      const figure = item.tagName === 'IMG' || item.tagName === 'VIDEO' ? wrapInFigure(item) : item;
      const names = ownClasses(figure).filter((name) => !/^(inline-figure|bcv2-figure)/.test(name));
      setAttribute(figure, 'class', names.length ? names.join(' ') : null);
      setStyleVar(figure, '--w', null);
      setStyleVar(figure, '--ar', shapeOf(figure.querySelector(MEDIA)).toFixed(3));
      setSizes(figure, ROW_SIZES);
      return figure;
    }

    function asSinglePhoto(item) {
      const figure = item.tagName === 'IMG' || item.tagName === 'VIDEO' ? wrapInFigure(item) : item;
      setStyleVar(figure, '--ar', null);
      setStyleVar(figure, '--w', null);
      const names = ownClasses(figure).filter((name) => !/^inline-figure--/.test(name));
      if (!names.some((name) => name === 'inline-figure' || name === 'bcv2-figure')) names.push(fileOf(current.region).startsWith('src/bcv2/') ? 'bcv2-figure' : 'inline-figure');
      setAttribute(figure, 'class', names.join(' '));
      setSizes(figure, names.includes('bcv2-figure-tall') ? TALL_SIZES : COLUMN_SIZES);
      return figure;
    }

    function tidyRow(row) {
      if (!row?.isConnected) return;
      const gallery = row.parentElement?.closest(GALLERY);
      const photos = Array.from(row.children).filter((child) => child.tagName === 'FIGURE');
      const caption = rowCaptionOf(row);
      if (!photos.length) {
        if (caption) { leadingSpace(caption)?.remove(); caption.remove(); }
        leadingSpace(row)?.remove();
        row.remove();
      } else if (photos.length === 1 && gallery && gallery.querySelectorAll(ROW).length === 1) {
        // The row's caption becomes the photo's own, unless it has one.
        const single = asSinglePhoto(photos[0]);
        if (caption && !isEmptyText(caption) && !single.querySelector(':scope > figcaption')) {
          const figcaption = single.ownerDocument.createElement('figcaption');
          figcaption.append(...caption.childNodes);
          single.append(figcaption);
        }
        gallery.replaceWith(single);
      }
      if (gallery?.isConnected && !gallery.querySelector('figure')) { leadingSpace(gallery)?.remove(); gallery.remove(); }
    }

    function dropTarget(document, x, y, item, region) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !region.contains(hit) || item.contains(hit)) return null;
      const hitImage = hit.closest(MEDIA);
      const photo = hitImage && region.contains(hitImage) ? photoItem(hitImage) : (hit.closest('figure') && region.contains(hit.closest('figure')) ? hit.closest('figure') : null);
      if (photo && photo !== item && !item.contains(photo)) {
        const box = photo.getBoundingClientRect();
        const across = (x - box.left) / box.width;
        if (across < 0.3) return { kind: 'beside', side: 'before', target: photo };
        if (across > 0.7) return { kind: 'beside', side: 'after', target: photo };
        const gallery = photo.closest(GALLERY);
        const outer = gallery && region.contains(gallery) ? gallery : photo;
        if (outer.contains(item)) return null;
        return { kind: 'flow', side: y < box.top + box.height / 2 ? 'before' : 'after', target: outer };
      }
      // The empty space at the end of a column: the photo goes to the column's end.
      const column = hit.closest('.column');
      if (column && region.contains(column) && hit === column) return { kind: 'append', target: column };
      let block = blockFor(hit, region);
      if (!block) return null;
      block = flowAnchor(block, region);
      if (block === item || block.contains(item) || item.contains(block)) return null;
      const box = block.getBoundingClientRect();
      return { kind: 'flow', side: y < box.top + box.height / 2 ? 'before' : 'after', target: block };
    }

    function showDropBar(document, drop) {
      let bar = document.getElementById('studio-drop-bar');
      if (!drop) { bar?.remove(); return; }
      if (!bar) { bar = document.createElement('div'); bar.id = 'studio-drop-bar'; document.body.append(bar); }
      const view = document.defaultView;
      const box = drop.target.getBoundingClientRect();
      let left; let top; let width; let height;
      if (drop.kind === 'beside') {
        left = drop.side === 'before' ? box.left - 6 : box.right + 2; top = box.top; width = 4; height = box.height;
        bar.dataset.hint = 'Side by side';
      } else {
        const bottom = drop.kind === 'append' ? (drop.target.lastElementChild?.getBoundingClientRect().bottom ?? box.top) + 6 : null;
        left = box.left; width = box.width; height = 4;
        top = drop.kind === 'append' ? bottom : drop.side === 'before' ? box.top - 6 : box.bottom + 2;
        bar.dataset.hint = 'On its own line';
      }
      Object.assign(bar.style, { left: `${left + view.scrollX}px`, top: `${top + view.scrollY}px`, width: `${width}px`, height: `${height}px` });
    }

    function startPhotoDrag(frame, event) {
      if (event.button !== 0) return;
      const image = event.target.closest?.(MEDIA);
      const region = image?.closest('[data-studio-region][contenteditable="true"]');
      if (!image || !region || image.closest('.studio-chip')) return;
      const document = frame.contentDocument;
      const item = photoItem(image);
      const start = { x: event.clientX, y: event.clientY };
      let ghost = null;
      let drop = null;
      // One drag at a time: a press whose release the page never saw (let go outside the
      // preview) is dropped, not left waiting to move its photo along with the next one.
      cancelPhotoDrag?.();
      const move = (moveEvent) => {
        if (!(moveEvent.buttons & 1)) { cancel(); return; }
        if (!ghost) {
          if (Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < 6) return;
          ghost = document.createElement('img');
          ghost.id = 'studio-drag-ghost';
          ghost.src = image.tagName === 'VIDEO' ? image.poster : image.currentSrc || image.src;
          document.body.append(ghost);
          item.classList.add('studio-drag-source');
          // No text selection while dragging. The caret stays beside the photo (where the
          // press put it): with no selection at all, Chrome would put it at the page's top.
          const selection = document.getSelection();
          if (selection?.rangeCount && !selection.isCollapsed) selection.collapseToEnd();
        }
        moveEvent.preventDefault();
        ghost.style.left = `${moveEvent.clientX}px`;
        ghost.style.top = `${moveEvent.clientY}px`;
        drop = dropTarget(document, moveEvent.clientX, moveEvent.clientY, item, region);
        showDropBar(document, drop);
      };
      const cancel = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', end);
        cancelPhotoDrag = null;
        ghost?.remove();
        item.classList.remove('studio-drag-source');
        showDropBar(document, null);
      };
      cancelPhotoDrag = cancel;
      const end = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', end);
        cancelPhotoDrag = null;
        if (!ghost) return;
        ghost.remove();
        item.classList.remove('studio-drag-source');
        showDropBar(document, null);
        // Swallow the click this drag's release makes, and only that one: a drag that ends
        // over another element makes no click, and the next real click must still count.
        suppressClick = true;
        frame.contentWindow.setTimeout(() => { suppressClick = false; }, 0);
        if (drop) step(() => movePhoto(frame, region, item, drop));
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', end);
    }

    function movePhoto(frame, region, item, drop) {
      current = { ...current, frame, region };
      const sourceRow = item.parentElement?.closest(ROW);
      leadingSpace(item)?.remove();
      item.remove();
      tidyRow(sourceRow);
      if (!drop.target.isConnected) { host.toast('That spot moved; drop the photo again.'); markDirty(frame, region); return; }
      let placed;
      if (drop.kind === 'beside') {
        placed = asRowPhoto(item);
        const row = drop.target.parentElement?.matches(ROW) ? drop.target.parentElement : null;
        if (row) drop.target[drop.side === 'before' ? 'before' : 'after'](placed);
        else {
          const document = item.ownerDocument;
          const gallery = document.createElement('div');
          gallery.className = 'gallery';
          const newRow = document.createElement('div');
          newRow.className = 'gallery-row';
          gallery.append(newRow);
          drop.target.replaceWith(gallery);
          const target = asRowPhoto(drop.target);
          newRow.append(...(drop.side === 'before' ? [placed, target] : [target, placed]));
        }
      } else if (drop.kind === 'append') {
        placed = asSinglePhoto(item);
        drop.target.append(placed);
      } else {
        placed = asSinglePhoto(item);
        const space = leadingSpace(drop.target)?.cloneNode();
        if (drop.side === 'before') drop.target.before(...[placed, space].filter(Boolean));
        else drop.target.after(...[space, placed].filter(Boolean));
      }
      markDirty(frame, region);
      pickedBlock = null;
      selectMedia(frame, placed.querySelector(MEDIA) || placed);
    }

    // Selects a photo or video the way a click on it does: the caret just after it, so it
    // stays selected and Enter or typing starts a paragraph below it. (With no caret at all,
    // Chrome puts one at the top of the page, and the title would be selected instead.)
    function selectMedia(frame, media) {
      const range = frame.contentDocument.createRange();
      range.setStartAfter(media);
      range.collapse(true);
      const selection = frame.contentWindow.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      current.range = range.cloneRange();
      updateCurrent(frame, media);
    }

    // ---- Columns: .columns > .column, widths in --cols (fr units). Drag the line between
    // two columns to resize them; phones stack the columns.
    const columnsOf = (node) => {
      const columns = node?.closest?.('.columns');
      return columns && current.region?.contains(columns) ? columns : null;
    };
    let columnDrag = false;
    const columnList = (columns) => Array.from(columns.children).filter((child) => child.classList.contains('column'));

    function setColumnShares(columns, shares) {
      const total = shares.reduce((sum, value) => sum + value, 0);
      setStyleVar(columns, '--cols', shares.map((value) => `${Math.round((value / total) * 100)}fr`).join(' '));
    }

    function placeColumnHandles() {
      const document = current.frame?.contentDocument;
      if (!document) return;
      document.querySelectorAll('.studio-col-handle').forEach((handle) => handle.remove());
      const columns = columnsOf(current.block) || columnsOf(current.target);
      if (!columns) return;
      const view = document.defaultView;
      const list = columnList(columns);
      const box = columns.getBoundingClientRect();
      list.slice(0, -1).forEach((column, index) => {
        const left = column.getBoundingClientRect().right;
        const right = list[index + 1].getBoundingClientRect().left;
        const handle = document.createElement('div');
        handle.className = 'studio-col-handle';
        handle.title = 'Drag to resize the columns';
        Object.assign(handle.style, { left: `${(left + right) / 2 + view.scrollX}px`, top: `${box.top + view.scrollY}px`, height: `${box.height}px` });
        handle.addEventListener('mousedown', (event) => event.preventDefault());
        handle.addEventListener('pointerdown', (event) => {
          event.preventDefault();
          event.stopPropagation();
          handle.setPointerCapture(event.pointerId);
          columnDrag = true;
          beginGesture();
          const widths = list.map((each) => each.getBoundingClientRect().width);
          const pairLeft = column.getBoundingClientRect().left;
          const pairRight = list[index + 1].getBoundingClientRect().right;
          const move = (moveEvent) => {
            let share = (moveEvent.clientX - pairLeft) / (pairRight - pairLeft);
            // Halves and thirds pull the line to them.
            for (const stop of [1 / 3, 1 / 2, 2 / 3]) if (Math.abs(share - stop) < 0.025) share = stop;
            share = Math.max(0.15, Math.min(0.85, share));
            const pair = widths[index] + widths[index + 1];
            const shares = widths.slice();
            shares[index] = pair * share;
            shares[index + 1] = pair * (1 - share);
            setColumnShares(columns, shares);
            const now = column.getBoundingClientRect().right;
            const next = list[index + 1].getBoundingClientRect().left;
            handle.style.left = `${(now + next) / 2 + view.scrollX}px`;
          };
          let ended = false;
          const end = () => {
            if (ended) return;
            ended = true;
            handle.removeEventListener('pointermove', move);
            columnDrag = false;
            endGesture();
            placeColumnHandles();
            host.renderContext(describe());
          };
          handle.addEventListener('pointermove', move);
          handle.addEventListener('pointerup', end, { once: true });
          handle.addEventListener('lostpointercapture', end, { once: true });
        });
        document.body.append(handle);
      });
    }

    function columnsAction(action) {
      const columns = columnsOf(current.block) || columnsOf(current.target);
      if (!columns) return;
      const list = columnList(columns);
      const presets = { 'cols-1-1': [1, 1], 'cols-2-1': [2, 1], 'cols-1-2': [1, 2], 'cols-1-1-1': [1, 1, 1] };
      if (presets[action]) {
        if (presets[action].length !== list.length) return;
        setColumnShares(columns, presets[action]);
      } else if (action === 'cols-add') {
        const last = list.at(-1);
        // A new column starts empty, with its "Empty column" line to type in.
        last.after(...[leadingSpace(last)?.cloneNode(), Object.assign(columns.ownerDocument.createElement('div'), { className: 'column' })].filter(Boolean));
        setColumnShares(columns, columnList(columns).map(() => 1));
      } else if (action === 'cols-remove' && list.length > 2) {
        const last = list.at(-1);
        // What the last column holds moves into the one before it, unless it's empty.
        const blocks = Array.from(last.children);
        const empty = !blocks.length || (blocks.length === 1 && blocks[0].tagName === 'P' && (isEmptyText(blocks[0]) || blocks[0].textContent.trim() === 'Text'));
        if (!empty) list.at(-2).append(...last.childNodes);
        leadingSpace(last)?.remove();
        last.remove();
        setColumnShares(columns, columnList(columns).map(() => 1));
      } else if (action === 'cols-unwrap') {
        // Back to one column: the columns' contents in order, at full width.
        const nodes = list.flatMap((each) => Array.from(each.childNodes));
        columns.replaceWith(...nodes);
        current.block = null;
      } else return;
      markDirty(current.frame, current.region);
      updateCurrent(current.frame, current.target || current.block || current.region);
    }

    // ---- Boxes: outlines every box on the page with its name, so the layout shows ----
    let xray = false;
    let xrayTimer = null;
    const XRAY_BOXES = '.columns, .column, .gallery, .gallery-row, .bcv2-gallery, .bcv2-gallery-row, figure, .update-card, details, section, blockquote, table';

    function drawXray(frame) {
      const document = frame.contentDocument;
      if (!document?.body) return;
      document.documentElement.classList.toggle('studio-xray', xray);
      document.querySelectorAll('.studio-xray-tag').forEach((tag) => tag.remove());
      if (!xray) return;
      const view = document.defaultView;
      editableRegions(document).forEach((region) => {
        [region, ...region.querySelectorAll(XRAY_BOXES)].forEach((element) => {
          const box = element.getBoundingClientRect();
          if (!box.width || !box.height) return;
          // Nested boxes that start at the same corner stack their names downward.
          let depth = 0;
          for (let parent = element.parentElement; parent && parent !== region.parentElement; parent = parent.parentElement) {
            if (parent === region || parent.matches(XRAY_BOXES)) {
              const outer = parent.getBoundingClientRect();
              if (Math.abs(outer.top - box.top) < 4 && Math.abs(outer.left - box.left) < 4) depth += 1;
            }
          }
          const tag = document.createElement('div');
          tag.className = 'studio-xray-tag';
          const share = element.matches('.column, .gallery-row > figure, .bcv2-gallery-row > figure') && element.parentElement
            ? ` · ${Math.round((box.width / element.parentElement.getBoundingClientRect().width) * 100)}%` : '';
          tag.textContent = `${nameOf(element)}${share}`;
          tag.style.left = `${box.left + view.scrollX}px`;
          tag.style.top = `${box.top + view.scrollY + depth * 15}px`;
          document.body.append(tag);
        });
      });
    }

    function scheduleXray() {
      if (!xray) return;
      clearTimeout(xrayTimer);
      xrayTimer = setTimeout(() => frames().forEach(drawXray), 250);
    }

    // ---- The photo popup in Studio: where the selected photo is on screen, and applying a
    // new quality's files to it.
    function photoBox() {
      const image = current.target?.matches?.(MEDIA) ? current.target : null;
      if (!image?.isConnected || !current.frame?.isConnected) return null;
      const frameBox = current.frame.getBoundingClientRect();
      const scale = frameBox.width / current.frame.offsetWidth;
      const box = image.getBoundingClientRect();
      return { left: frameBox.left + box.left * scale, top: frameBox.top + box.top * scale, right: frameBox.left + box.right * scale, bottom: frameBox.top + box.bottom * scale, frame: frameBox };
    }

    // A new quality's files on the selected photo: one step, which remembers both qualities
    // so undo and redo can make that quality's files again ({ src, from, to }).
    function applyPhotoFiles(images, photo = null) {
      const image = current.target?.matches?.(MEDIA) ? current.target : null;
      if (!image || !images?.length) return;
      commit();
      // ?studio-v makes the preview fetch the new file; saving leaves it out.
      putPhotoFiles(image, images, `?studio-v=${Date.now()}`);
      const entry = commit();
      if (entry && photo?.src) entry.photo = photo;
    }

    function putPhotoFiles(image, images, stamp) {
      if (image.tagName === 'VIDEO') { setVideoFiles(image, images, stamp); return; }
      const largest = images[images.length - 1];
      setAttribute(image, 'src', `${images[0].src}${stamp}`);
      setAttribute(image, 'srcset', images.map((each) => `${each.src}${stamp} ${each.width}w`).join(', '));
      setAttribute(image, 'width', String(largest.width));
      setAttribute(image, 'height', String(largest.height));
      const figure = image.closest('figure');
      if (figure && styleVar(figure, '--ar')) setStyleVar(figure, '--ar', (largest.width / largest.height).toFixed(3));
    }

    // ---- Saving ----

    // The region's HTML as template source: code chips and code-bearing tags go back to
    // their source, editing marks come off, and typed "{{" can't start Nunjucks.
    // New blocks typed on the page touch each other (<p>…</p><p>…</p>). In a box whose
    // template puts blocks on their own lines, give each new block its own line with the
    // box's indentation, so the saved template reads like the rest of it.
    function tidy(parent, parentIndent) {
      if (parent.nodeType !== 1 || parent.tagName === 'PRE') return;
      const kids = Array.from(parent.childNodes);
      const lineBreaks = kids.filter((node) => node.nodeType === 3 && !node.textContent.trim() && node.textContent.includes('\n'));
      if (lineBreaks.length) {
        const sample = lineBreaks.find((node) => node.nextSibling) || lineBreaks[0];
        const indent = sample.textContent.slice(sample.textContent.lastIndexOf('\n') + 1);
        const isWhite = (node) => node?.nodeType === 3 && !node.textContent.trim();
        kids.forEach((node) => {
          if (node.nodeType !== 1 || !BLOCK_TAGS.has(node.tagName)) return;
          if (!isWhite(node.previousSibling) && (!node.previousSibling || (node.previousSibling.nodeType === 1 && BLOCK_TAGS.has(node.previousSibling.tagName)))) node.before(`\n${indent}`);
        });
        const last = parent.lastChild;
        if (last?.nodeType === 1 && BLOCK_TAGS.has(last.tagName)) parent.append(`\n${parentIndent}`);
      }
      Array.from(parent.children).forEach((child) => {
        const before = child.previousSibling;
        const own = before?.nodeType === 3 && before.textContent.includes('\n') ? before.textContent.slice(before.textContent.lastIndexOf('\n') + 1) : parentIndent;
        tidy(child, own);
      });
    }

    function serialize(region) {
      const clone = region.cloneNode(true);
      // Made when the site builds, or Studio's own controls: never saved.
      clone.querySelectorAll('[data-generated], [data-studio-ui], [data-studio-cover]').forEach((element) => element.remove());
      clone.querySelectorAll('figure figure').forEach((inner) => { if (inner.isConnected) inner.parentElement.closest('figure').after(inner); });
      // A card (figure.post-card) is filled in at build, so it's empty here and stays.
      clone.querySelectorAll('figure').forEach((figure) => { if (!figure.matches('[data-card]') && !figure.querySelector('img, picture, video, svg, iframe, .studio-chip')) figure.remove(); });
      // The clipboard's fragment marks, from text pasted before Studio removed them; comments
      // written in the template stay.
      removeComments(clone, (comment) => /^\s*(Start|End)Fragment\s*$/.test(comment.data));
      // Captions left empty aren't saved, nor an empty column's line to type in.
      clone.querySelectorAll(CAPTIONS).forEach((caption) => { if (isEmptyText(caption)) { leadingSpace(caption)?.remove(); caption.remove(); } });
      clone.querySelectorAll('.studio-empty-block').forEach((block) => { if (isEmptyText(block)) { leadingSpace(block)?.remove(); block.remove(); } });
      const space = leadingSpace(region)?.textContent || '';
      tidy(clone, space.includes('\n') ? space.slice(space.lastIndexOf('\n') + 1) : '');
      const pieces = [];
      clone.querySelectorAll('[data-studio-was-open]').forEach((details) => {
        if (details.getAttribute('data-studio-was-open') === '1') details.setAttribute('open', '');
        else details.removeAttribute('open');
      });
      clone.querySelectorAll('.studio-chip').forEach((chip) => {
        if (!clone.contains(chip) || chip.parentElement?.closest('.studio-chip')) return;
        pieces.push(decode(chip.dataset.studioExpr));
        chip.replaceWith(clone.ownerDocument.createTextNode(`\u0000${pieces.length - 1}\u0000`));
      });
      clone.querySelectorAll('[data-studio-open]').forEach((element) => {
        pieces.push(decode(element.dataset.studioOpen));
        element.removeAttribute('data-studio-open');
        element.setAttribute('data-studio-k', String(pieces.length - 1));
      });
      // Chrome wraps text in styled spans and <font> when blocks merge; drop those.
      clone.querySelectorAll('font, span').forEach((element) => {
        const attributes = Array.from(element.attributes).map((attribute) => attribute.name);
        if (element.tagName === 'FONT' || (attributes.length && attributes.every((name) => name === 'style'))) element.replaceWith(...element.childNodes);
      });
      clone.querySelectorAll('b, i').forEach((element) => {
        if (element.attributes.length) return;
        const replacement = clone.ownerDocument.createElement(element.tagName === 'B' ? 'strong' : 'em');
        replacement.append(...element.childNodes);
        element.replaceWith(replacement);
      });
      [clone, ...clone.querySelectorAll('*')].forEach((element) => {
        Array.from(element.attributes).forEach((attribute) => {
          if ((attribute.name.startsWith('data-studio-') && attribute.name !== 'data-studio-k') || attribute.name === 'contenteditable' || attribute.name === 'spellcheck') element.removeAttribute(attribute.name);
        });
        Array.from(element.classList || []).filter((name) => name.startsWith('studio-')).forEach((name) => element.classList.remove(name));
        if (element.getAttribute('class') === '') element.removeAttribute('class');
      });
      let html = plainSpaces(clone.innerHTML.split(CARET_SPACER).join('')).replace(/\?studio-v=\d+/g, '');
      html = html.replace(/\{(?=[{%#])/g, '&#123;');
      html = html.replace(/<([a-zA-Z][\w-]*)\b[^>]*?\sdata-studio-k="(\d+)"[^>]*>/g, (_, name, index) => pieces[Number(index)]);
      html = html.replace(/\u0000(\d+)\u0000/g, (_, index) => pieces[Number(index)]);
      html = html.replace(new RegExp(`\\s(${BOOLEAN_ATTRIBUTES.join('|')})=""`, 'g'), ' $1');
      return html;
    }

    // Removes HTML comments under root; with a test, only the ones it accepts.
    function removeComments(root, test = () => true) {
      const walker = root.ownerDocument.createTreeWalker(root, 128);
      const comments = [];
      while (walker.nextNode()) if (test(walker.currentNode)) comments.push(walker.currentNode);
      comments.forEach((comment) => comment.remove());
    }

    function cleanPaste(html, document) {
      const holder = document.createElement('div');
      holder.innerHTML = html;
      // Copied HTML carries comments (Windows marks <!--StartFragment--> and the end); none stay.
      removeComments(holder);
      const walk = (node) => {
        Array.from(node.children).forEach((child) => {
          walk(child);
          if (child.matches('.studio-chip[data-studio-expr]')) return;
          if (child.tagName === 'B') { const strong = document.createElement('strong'); strong.append(...child.childNodes); child.replaceWith(strong); return; }
          if (child.tagName === 'I') { const em = document.createElement('em'); em.append(...child.childNodes); child.replaceWith(em); return; }
          if (['H5', 'H6'].includes(child.tagName)) { const heading = document.createElement('h4'); heading.append(...child.childNodes); child.replaceWith(heading); return; }
          if (child.tagName === 'STRIKE') { const struck = document.createElement('s'); struck.append(...child.childNodes); child.replaceWith(struck); return; }
          if (!PASTE_TAGS.has(child.tagName)) { child.replaceWith(...child.childNodes); return; }
          const keep = PASTE_ATTRIBUTES[child.tagName] || [];
          Array.from(child.attributes).forEach((attribute) => { if (!keep.includes(attribute.name)) child.removeAttribute(attribute.name); });
          ['href', 'src'].forEach((name) => { if (child.hasAttribute(name)) child.setAttribute(name, safeHref(child.getAttribute(name))); });
        });
      };
      walk(holder);
      return holder.innerHTML;
    }

    // What a save would send: each changed part's HTML and each changed data text.
    function unsavedEdits() {
      commit();
      flushSyncs();
      const source = lastFrame?.contentDocument ? lastFrame : frames()[0];
      const regions = [];
      for (const id of dirtyRegions) {
        const element = source && regionsWithId(source.contentDocument, id)[0];
        if (element) regions.push({ id, html: serialize(element) });
      }
      const data = Array.from(dataEdits).filter(([original, value]) => original !== value).map(([original, value]) => ({ old: original, new: value }));
      return { regions, data };
    }

    async function save() {
      commit();
      flushSyncs();
      const source = lastFrame?.contentDocument ? lastFrame : frames()[0];
      // Undo keeps going back past a save; the history marks where the saved version is.
      const history = source ? histories.get(pagePath(source)) : null;
      const markSaved = () => { if (history) history.saved = history.undo.length; };
      const regions = [];
      for (const id of dirtyRegions) {
        const element = source && regionsWithId(source.contentDocument, id)[0];
        if (element) regions.push({ id, html: serialize(element) });
      }
      const data = Array.from(dataEdits).filter(([original, value]) => original !== value).map(([original, value]) => ({ old: original, new: value }));
      if (!regions.length && !data.length) { markSaved(); reset(); return []; }
      const sent = new Map(regions.map(({ id, html }) => [id, html]));
      const sentData = new Map(data.map((each) => [each.old, each.new]));
      const result = await host.api('/api/wysiwyg/save', { method: 'POST', body: JSON.stringify({ regions, data, partial: true }) });
      // Typing goes on while the save runs: what changed since it was sent stays unsaved, and
      // goes back into the rebuilt page.
      const late = editsSince(source, sent, sentData);
      markSaved();
      reset();
      lateEdits = late;
      if (result.note) host.toast(result.note);
      // Data text that changed elsewhere after the page loaded, so it wasn't saved.
      return result.skipped || [];
    }

    // Clears what's selected and unsaved for a fresh load of the page. Each page's undo
    // history stays.
    function reset() {
      clearTimeout(commitTimer);
      commitTimer = null;
      pending.clear();
      committed.clear();
      loaded.clear();
      gesture = 0;
      lastCaret = null;
      dirtyRegions.clear();
      dataEdits.clear();
      dataMatches.clear();
      syncTimers.forEach((timer) => clearTimeout(timer));
      syncTimers.clear();
      current = { frame: null, region: null, block: null, target: null, range: null };
      pickedBlock = null;
      currentPath = [];
      pendingDraft = null;
      draftNotice = false;
      lateEdits = null;
      baseHashes.clear();
      host.renderContext({ kind: 'none' });
    }

    async function uploadPhotos(files) {
      const forPath = fileOf(current.region);
      const results = [];
      for (const file of files) {
        const { images } = await host.api('/api/source/photo', { method: 'POST', body: JSON.stringify({ name: file.name, data: await host.fileData(file), forPath }) });
        results.push(images);
      }
      return results;
    }

    // A video plays like a GIF: on its own, muted, looping, inline on phones. The poster
    // shows until it plays.
    const isVideoFiles = (images) => images.some((each) => each.type?.startsWith('video/'));
    function videoHtml(images, label = 'Describe the video') {
      const sources = images.filter((each) => each.type?.startsWith('video/'));
      const poster = images.find((each) => each.poster);
      return `<video autoplay muted loop playsinline${poster ? ` poster="${poster.src}"` : ''} width="${sources[0].width}" height="${sources[0].height}" aria-label="${escapeAttribute(label)}">${sources.map((each) => `<source src="${each.src}" type="${each.type}">`).join('')}</video>`;
    }

    function setVideoFiles(video, images, stamp = '') {
      const sources = images.filter((each) => each.type?.startsWith('video/'));
      const poster = images.find((each) => each.poster);
      video.querySelectorAll('source').forEach((source) => source.remove());
      sources.forEach((each) => {
        const source = video.ownerDocument.createElement('source');
        source.setAttribute('src', `${each.src}${stamp}`);
        source.setAttribute('type', each.type);
        video.append(source);
      });
      setAttribute(video, 'poster', poster ? `${poster.src}${stamp}` : null);
      setAttribute(video, 'width', String(sources[0].width));
      setAttribute(video, 'height', String(sources[0].height));
      const figure = video.closest('figure');
      if (figure && styleVar(figure, '--ar')) setStyleVar(figure, '--ar', (sources[0].width / sources[0].height).toFixed(3));
      video.load();
      changed();
    }

    function figureHtml(images, { gallery = false } = {}) {
      const largest = images.find((each) => each.type?.startsWith('video/')) || images[images.length - 1];
      const portrait = largest.height > largest.width;
      const bcv2 = fileOf(current.region).startsWith('src/bcv2/');
      const srcset = images.map((image) => `${image.src} ${image.width}w`).join(', ');
      // Only the BCv2 guide shows tall photos narrower (bcv2-figure-tall); elsewhere every
      // photo fills the column.
      const sizes = gallery ? ROW_SIZES : (portrait && bcv2 ? TALL_SIZES : COLUMN_SIZES);
      // Outside BCv2, a photo uses the site's inline-figure style (full column, kept in ratio).
      const figureClass = gallery ? '' : bcv2 ? ` class="bcv2-figure${portrait ? ' bcv2-figure-tall' : ''}"` : ' class="inline-figure"';
      const ratio = gallery ? ` style="--ar: ${(largest.width / largest.height).toFixed(3)}"` : '';
      const media = isVideoFiles(images) ? videoHtml(images)
        : `<img src="${images[0].src}" srcset="${srcset}" sizes="${sizes}" width="${largest.width}" height="${largest.height}" alt="" loading="lazy" decoding="async">`;
      return `<figure${figureClass}${ratio}>${media}${gallery ? '' : '<figcaption><br></figcaption>'}</figure>`;
    }

    async function insertPhotos(files, asRow) {
      if (!current.region) { host.toast('Click where the photo goes on the page first.'); return; }
      host.setState(files.some((file) => /^video\//.test(file.type) || file.type === 'image/gif') ? 'Making the video…' : 'Resizing photos…', 'busy');
      const all = await uploadPhotos(files);
      host.setState('Unsaved changes', 'busy');
      // Adding the photos is a step of its own, apart from typing done while they were made.
      commit();
      let placed;
      if (asRow === 'text') placed = insertBlock(`<div class="columns"><div class="column">${figureHtml(all[0])}</div><div class="column"><p>Text beside the photo</p></div></div>`);
      else if (asRow || all.length > 1) placed = insertBlock(`<div class="gallery"><div class="gallery-row">${all.map((images) => figureHtml(images, { gallery: true })).join('')}</div></div>`);
      else placed = insertBlock(figureHtml(all[0]));
      // The new photo is what's selected (with its quality popup), not its caption's text.
      const image = placed?.querySelector?.(MEDIA);
      if (image) selectMedia(current.frame, image);
      commit();
    }

    // Replace… keeps the photo's place, frame, caption and description; a photo can become a
    // video and the other way round.
    async function replacePhoto(file) {
      let image = current.target;
      if (!image?.matches(MEDIA)) return;
      host.setState(/^video\//.test(file.type) || file.type === 'image/gif' ? 'Making the video…' : 'Resizing the photo…', 'busy');
      const [images] = await uploadPhotos([file]);
      commit();
      const video = isVideoFiles(images);
      const label = image.getAttribute(image.tagName === 'VIDEO' ? 'aria-label' : 'alt') || '';
      if (video !== (image.tagName === 'VIDEO')) {
        const holder = image.ownerDocument.createElement('div');
        holder.innerHTML = video ? videoHtml(images, label || 'Describe the video')
          : `<img src="${images[0].src}" sizes="${image.closest(ROW) ? ROW_SIZES : COLUMN_SIZES}" alt="${escapeAttribute(label)}" loading="lazy" decoding="async">`;
        const replacement = holder.firstElementChild;
        image.replaceWith(replacement);
        image = replacement;
        current.target = replacement;
      }
      if (video) setVideoFiles(image, images);
      else {
        const largest = images[images.length - 1];
        setAttribute(image, 'src', images[0].src);
        setAttribute(image, 'srcset', images.length > 1 ? images.map((each) => `${each.src} ${each.width}w`).join(', ') : null);
        setAttribute(image, 'width', String(largest.width));
        setAttribute(image, 'height', String(largest.height));
        const figure = image.closest('figure');
        if (figure && styleVar(figure, '--ar')) setStyleVar(figure, '--ar', (largest.width / largest.height).toFixed(3));
      }
      changed();
      host.setState('Unsaved changes', 'busy');
      selectMedia(current.frame, image);
      commit();
    }

    return {
      enable, isDirty, save, unsavedEdits, reset, hasLate: () => Boolean(lateEdits), act, hoverPath, keyChip, blockAction, restoreSelection, hasSelection, insertPhotos, replacePhoto, draft, hash,
      photoBox, applyPhotoFiles,
      insertBlock: (html) => step(() => insertBlock(html)),
      insertInline: (html) => step(() => insertInline(html)),
      // Undo and redo, and what Studio's own buttons and keys need of them.
      undo: () => travel(true),
      redo: () => travel(false),
      checkpoint: () => { if (!gesture) commit(); },
      step,
      dropUnsaved,
      clearHistory,
      setXray: (on) => { xray = Boolean(on); frames().forEach(drawXray); },
      useDraft: (value, quiet = false) => { pendingDraft = value && Array.isArray(value.regions) && Array.isArray(value.data) ? value : null; draftNotice = quiet; },
      current: () => current,
      describe: () => describe(),
      editableCount: (document) => editableRegions(document).length
    };
  };
}());
