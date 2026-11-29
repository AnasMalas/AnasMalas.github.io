'use strict';

// Studio previews only (tools/studio-eleventy.js): marks the parts of a page template
// that Studio's on-page editor can write back. The real build never uses this.
//
// A region is the outermost element whose inside is plain HTML: no {% %} tags, no
// `| safe` output, no scripts or form controls, not inside a loop or macro, and well
// formed. It gets data-studio-region="<file>:<start>:<end>", the offsets of its inner
// source in the file, and Studio saves an edited region by replacing exactly that range.
// Inside a region each {{ }} in text becomes a locked chip that carries its source, and
// each tag with {{ }} in its attributes carries its source tag, so saving keeps both.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const NEVER_REGION = new Set(['html', 'head', 'body', 'main', 'title', 'script', 'style', 'template', 'noscript', 'select', 'option', 'textarea', 'button', 'form', 'iframe', 'svg', 'canvas', 'video', 'audio', 'object', 'embed', 'input', 'meta', 'link']);
// A <video> can sit inside a region (Studio adds them as photos that play like GIFs); it's
// never a region itself.
const FORBIDDEN_INSIDE = new Set(['script', 'style', 'template', 'noscript', 'form', 'input', 'select', 'textarea', 'button', 'iframe', 'canvas', 'audio', 'object', 'embed', 'main', 'body', 'head']);
const REPEATING = new Set(['for', 'macro', 'call', 'raw', 'verbatim', 'filter']);
const OPENERS = new Set(['for', 'if', 'macro', 'call', 'raw', 'verbatim', 'filter', 'block', 'autoescape', 'set']);
const CLOSERS = { endfor: 'for', endif: 'if', endmacro: 'macro', endcall: 'call', endraw: 'raw', endverbatim: 'verbatim', endfilter: 'filter', endblock: 'block', endautoescape: 'autoescape', endset: 'set' };

// Finds the end of an HTML tag that starts at `start`, stepping over quoted values and
// Nunjucks delimiters, which can contain ">".
function tagEnd(source, start) {
  let quote = null;
  for (let index = start + 1; index < source.length; index += 1) {
    const pair = source.slice(index, index + 2);
    if (pair === '{{' || pair === '{%' || pair === '{#') {
      const close = source.indexOf({ '{{': '}}', '{%': '%}', '{#': '#}' }[pair], index + 2);
      if (close < 0) return -1;
      index = close + 1;
      continue;
    }
    const character = source[index];
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '>') {
      return index + 1;
    }
  }
  return -1;
}

function tokenize(source) {
  const tokens = [];
  let index = 0;
  let textStart = 0;
  const flushText = (end) => {
    if (end > textStart) tokens.push({ type: 'text', start: textStart, end });
  };
  while (index < source.length) {
    const pair = source.slice(index, index + 2);
    if (pair === '{{' || pair === '{%' || pair === '{#') {
      const close = source.indexOf({ '{{': '}}', '{%': '%}', '{#': '#}' }[pair], index + 2);
      if (close < 0) return null;
      flushText(index);
      const token = { type: { '{{': 'expr', '{%': 'tag', '{#': 'comment' }[pair], start: index, end: close + 2, body: source.slice(index + 2, close) };
      if (token.type === 'tag') token.name = (token.body.match(/^-?\s*(\w+)/) || [])[1] || '';
      tokens.push(token);
      index = textStart = close + 2;
      if (token.type === 'tag' && (token.name === 'raw' || token.name === 'verbatim')) {
        const ending = new RegExp(`\\{%-?\\s*end${token.name}\\s*-?%\\}`, 'g');
        ending.lastIndex = index;
        const found = ending.exec(source);
        if (!found) return null;
        tokens.push({ type: 'opaque', start: index, end: found.index });
        tokens.push({ type: 'tag', name: `end${token.name}`, start: found.index, end: found.index + found[0].length, body: '' });
        index = textStart = found.index + found[0].length;
      }
      continue;
    }
    if (source[index] === '<') {
      if (source.startsWith('<!--', index)) {
        const close = source.indexOf('-->', index + 4);
        if (close < 0) return null;
        flushText(index);
        tokens.push({ type: 'htmlcomment', start: index, end: close + 3 });
        index = textStart = close + 3;
        continue;
      }
      const match = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(source.slice(index, index + 64));
      if (match) {
        const end = tagEnd(source, index);
        if (end < 0) return null;
        flushText(index);
        const name = match[2].toLowerCase();
        const text = source.slice(index, end);
        if (match[1]) {
          tokens.push({ type: 'close', name, start: index, end });
          index = textStart = end;
          continue;
        }
        tokens.push({
          type: 'open',
          name,
          start: index,
          end,
          selfClosing: /\/\s*>$/.test(text),
          nunjucks: /\{\{|\{%|\{#/.test(text),
          blockTag: /\{%/.test(text)
        });
        index = textStart = end;
        if (RAW_TEXT.has(name)) {
          const close = source.toLowerCase().indexOf(`</${name}`, end);
          if (close < 0) return null;
          tokens.push({ type: 'opaque', start: end, end: close });
          index = textStart = close;
        }
        continue;
      }
      if (source.startsWith('<!', index)) {
        const close = source.indexOf('>', index);
        if (close < 0) return null;
        flushText(index);
        tokens.push({ type: 'doctype', start: index, end: close + 1 });
        index = textStart = close + 1;
        continue;
      }
    }
    index += 1;
  }
  flushText(source.length);
  return tokens;
}

function buildTree(tokens) {
  const root = { name: '#root', children: [], tokens: [], parent: null, closed: true };
  let current = root;
  const blocks = [];
  let nextBlock = 0;
  const pathOf = () => blocks.map((block) => block.id).join('/');
  for (const token of tokens) {
    if (token.type === 'tag') {
      current.tokens.push(token);
      if (CLOSERS[token.name]) {
        const target = CLOSERS[token.name];
        for (let index = blocks.length - 1; index >= 0; index -= 1) {
          if (blocks[index].name === target) { blocks.length = index; break; }
        }
      } else if (OPENERS.has(token.name) && !(token.name === 'set' && /=/.test(token.body))) {
        blocks.push({ name: token.name, id: (nextBlock += 1) });
      }
      continue;
    }
    if (token.type === 'open') {
      const element = {
        name: token.name,
        open: token,
        parent: current,
        children: [],
        tokens: [],
        openPath: pathOf(),
        repeating: blocks.some((block) => REPEATING.has(block.name)),
        closed: false
      };
      current.tokens.push(token);
      current.children.push(element);
      if (VOID.has(token.name) || token.selfClosing) {
        element.closed = true;
        element.isVoid = true;
      } else {
        current = element;
      }
      continue;
    }
    if (token.type === 'close') {
      let element = current;
      while (element !== root && element.name !== token.name) element = element.parent;
      if (element === root) {
        current.malformed = true;
        continue;
      }
      for (let open = current; open !== element; open = open.parent) open.malformed = true;
      element.tokens.push(token);
      element.close = token;
      element.closed = true;
      element.closePath = pathOf();
      current = element.parent;
      continue;
    }
    current.tokens.push(token);
  }
  for (let open = current; open !== root; open = open.parent) open.malformed = true;
  return root;
}

// An expression that prints HTML from data (`| safe`, `content`, `caller()`) can hold
// anything, so a region can't contain one.
const htmlOutput = (body) => /\|\s*safe\b|\bcaller\s*\(|^\s*-?\s*content\b/.test(body);

function analyze(element) {
  let unsafe = !element.closed || element.malformed || (!element.isVoid && element.openPath !== element.closePath);
  for (const token of element.tokens) {
    if (token.type === 'tag' || token.type === 'opaque') unsafe = true;
    if (token.type === 'expr' && htmlOutput(token.body)) unsafe = true;
  }
  for (const child of element.children) {
    analyze(child);
    if (child.unsafe || FORBIDDEN_INSIDE.has(child.name) || child.open.blockTag) unsafe = true;
  }
  element.unsafe = unsafe;
  element.hasContent = element.children.length > 0 || element.tokens.some((token) => token.type === 'expr' || (token.type === 'text' && /\S/.test(token.source || '')));
}

function annotate(content, { file, offset = 0 }) {
  const tokens = tokenize(content);
  if (!tokens) return null;
  tokens.forEach((token) => { if (token.type === 'text') token.source = content.slice(token.start, token.end); });
  const root = buildTree(tokens);
  root.children.forEach(analyze);

  const edits = [];
  const insertInTag = (token, text) => {
    const position = token.selfClosing ? content.lastIndexOf('/', token.end - 1) : token.end - 1;
    edits.push({ start: position, end: position, text });
  };
  const encode = (text) => encodeURIComponent(text);

  const markInside = (element, insideSvg) => {
    for (const token of element.tokens) {
      if (token.type === 'expr' && !insideSvg) {
        const source = content.slice(token.start, token.end);
        edits.push({ start: token.start, end: token.end, text: `<span class="studio-chip" contenteditable="false" data-studio-expr="${encode(source)}">${source}</span>` });
      }
    }
    for (const child of element.children) {
      const svg = insideSvg || child.name === 'svg';
      if (child.open.nunjucks) insertInTag(child.open, ` data-studio-open="${encode(content.slice(child.open.start, child.open.end))}"`);
      if (child.name === 'svg' && !insideSvg) insertInTag(child.open, ' contenteditable="false"');
      markInside(child, svg);
    }
  };

  let regions = 0;
  const visit = (element) => {
    const isRegion = !element.unsafe && !element.repeating && !element.isVoid && element.hasContent && !NEVER_REGION.has(element.name);
    if (isRegion) {
      regions += 1;
      insertInTag(element.open, ` data-studio-region="${file}:${offset + element.open.end}:${offset + element.close.start}" data-studio-outer="${offset + element.open.start}:${offset + element.close.end}"`);
      markInside(element, false);
      return;
    }
    element.children.forEach(visit);
  };
  root.children.forEach(visit);
  if (!regions) return null;

  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let output = content;
  for (const edit of edits) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
  return output;
}

module.exports = { annotate, tokenize, buildTree };
