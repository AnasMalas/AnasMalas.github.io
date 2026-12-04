const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawn, fork } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const studioRoot = path.join(__dirname, 'studio');
// Previews are built into .studio-site with region marks for the on-page editor
// (tools/studio-eleventy.js). The real site still builds into _site. A second Studio, such
// as a test copy on another port, sets STUDIO_PREVIEW_DIR so the two don't share previews.
const previewRoot = path.resolve(root, process.env.STUDIO_PREVIEW_DIR || '.studio-site');
const { tokenize, buildTree } = require('./studio-annotate.js');
const host = '127.0.0.1';
const port = Number(process.env.STUDIO_PORT || 4173);
const token = crypto.randomBytes(24).toString('hex');
let mutation = Promise.resolve();

const mime = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8'
};

function command(program, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {
      cwd: root,
      windowsHide: true,
      env: process.env,
      ...options
    });
    let output = '';
    child.stdout?.on('data', (chunk) => { output += chunk; });
    child.stderr?.on('data', (chunk) => { output += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(output.trim());
      else reject(new Error(output.trim() || `${program} exited with code ${code}`));
    });
  });
}

const git = process.platform === 'win32' ? 'git.exe' : 'git';

// Build errors are shown in Studio: drop terminal colours and stack traces.
async function eleventy(args = []) {
  return command(process.execPath, [path.join(root, 'node_modules', '@11ty', 'eleventy', 'cmd.cjs'), ...args]).catch((error) => {
    const lines = error.message.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/)
      .map((line) => line.replace(/^\[11ty\]\s?/, ''))
      .filter((line) => !/^\s+at /.test(line) && !line.startsWith('Original error stack trace'));
    const fatal = lines.findIndex((line) => line.includes('Eleventy Fatal Error'));
    throw new Error(`The site didn't build:\n${lines.slice(0, fatal > 0 ? fatal : 24).join('\n').trim()}`);
  });
}

// The real site, into _site: Publish checks this builds before it commits.
async function build() {
  return eleventy();
}

// Studio's previews. Region marks need every file as it was when the preview was built,
// so this keeps a hash of each source file; on-page saves refuse a file that changed since.
// If marking fails, the previews still build, without on-page editing.
let previewHashes = new Map();
let previewNote = '';
async function buildPreview() {
  previewHashes = new Map(sourceFiles().map((file) => [relativeSource(file), readSource(file).hash]));
  try {
    await previewBuild('tools/studio-eleventy.js');
    previewNote = '';
  } catch (marked) {
    await previewBuild(null);
    previewNote = `On-page editing is off for this version: ${marked.message.split('\n').slice(0, 4).join(' ')}`;
  }
}

// The previews build in a worker that keeps Eleventy loaded (tools/studio-build-worker.js),
// about a second a build. If it stops, the next build starts a new one.
let buildWorker = null;
const workerJobs = new Map();
let workerJobId = 0;
const plainLines = (text) => String(text).replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/);
function startBuildWorker() {
  const child = fork(path.join(__dirname, 'studio-build-worker.js'), [], { cwd: root, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true });
  let errors = '';
  child.stderr.on('data', (chunk) => { errors = `${errors}${chunk}`.slice(-4000); });
  child.on('message', ({ id, ok, error }) => {
    const job = workerJobs.get(id);
    if (!job) return;
    workerJobs.delete(id);
    if (ok) job.resolve(); else job.reject(new Error(`The site didn't build:\n${plainLines(error).slice(0, 24).join('\n')}`));
  });
  child.on('exit', () => {
    if (buildWorker === child) buildWorker = null;
    const last = plainLines(errors.trim()).slice(-3).join(' ').trim();
    for (const job of workerJobs.values()) job.reject(new Error(`The preview builder stopped.${last ? ` ${last}` : ''}`));
    workerJobs.clear();
  });
  return child;
}
function previewBuild(config) {
  if (!buildWorker) buildWorker = startBuildWorker();
  const id = ++workerJobId;
  return new Promise((resolve, reject) => {
    workerJobs.set(id, { resolve, reject });
    buildWorker.send({ id, config, output: previewRoot });
  });
}

// Articles and projects: what their covers, tiles and link previews show, and the order of
// the Articles and Projects pages (src/_data/posts.json). Each article's page body is
// src/posts/<slug>.njk; a post with `page: 'own'` (The Negotiator II) has a page of its own.
const postsFile = path.join(root, 'src', '_data', 'posts.json');
const LISTS = ['articles', 'projects'];
function readPosts() {
  return JSON.parse(fs.readFileSync(postsFile, 'utf8'));
}
function postsText(data) {
  return `${JSON.stringify(data, null, 2)}\n`;
}
const postFile = (slug) => path.join(sourceRoot, 'posts', `${slug}.njk`);

function loadSiteModel() {
  const data = readPosts();
  const listsOf = (slug) => LISTS.filter((list) => (data.order?.[list] || []).includes(slug));
  const posts = Object.entries(data.posts || {}).map(([slug, entry]) => {
    const lists = listsOf(slug);
    const own = entry.page === 'own';
    const ownFile = own ? pageSource(entry.url) : null;
    // A subtile item has no page: Studio shows it on the Projects page, at its parent's tile.
    const link = entry.page === 'link';
    return {
      id: slug,
      type: 'post',
      title: entry.title || slug,
      url: link ? `/projects/${entry.parent ? `#${entry.parent}` : ''}` : entry.url,
      href: entry.url,
      link,
      parent: entry.parent || '',
      // As the site labels it (kindOf in .eleventy.js).
      kind: lists[0] === 'articles' ? 'Article' : ['Project', 'Open source'].includes(entry.kind) ? entry.kind : entry.repo ? 'Open source' : 'Project',
      lists,
      draft: Boolean(entry.draft),
      own,
      source: own ? (ownFile ? relativeSource(ownFile) : '') : link ? '' : `src/posts/${slug}.njk`,
      entry
    };
  });
  return {
    posts,
    order: data.order || {},
    home: data.home || {},
    // Pages with a `source` are templates: Studio edits them on the page and in the code panel.
    pages: [
      { id: 'home', type: 'page', title: 'Home page', url: '/', source: 'src/index.njk' },
      { id: 'articles', type: 'list', list: 'articles', title: 'Articles page', url: '/articles/', source: 'src/articles.njk' },
      { id: 'projects', type: 'list', list: 'projects', title: 'Projects page', url: '/projects/', source: 'src/projects.njk' },
      { id: 'about', type: 'page', title: 'About', url: '/about/', source: 'src/about.njk' },
      { id: 'bcv2-update', type: 'page', group: 'bcv2', title: 'Update page', url: '/bcv2/update/', source: 'src/bcv2/update.njk' },
      { id: 'bcv2-changelog', type: 'page', group: 'bcv2', title: 'Changelog', url: '/bcv2/changelog/', source: 'src/bcv2/changelog.njk' }
    ]
  };
}

// A place's settings (posts.json `variants`; the rules are cropOf in .eleventy.js): where the
// title goes, the frame's shape, the photo's zoom and position in the frame, and the color
// beyond it. The top of a page on desktop also has its layout and, in portrait, the photo's
// share of the width. `share` is the link preview's crop (renderLinkPreview).
function cleanVariants(input) {
  const allowed = {
    titlePlacement: new Set(['outside', 'top', 'bottom', 'left', 'right', 'fade']),
    frameAspect: new Set(['natural', 'wide', 'landscape', 'portrait', 'free']),
    cropFill: new Set(['blank', 'match'])
  };
  const numbers = {
    frameRatio: [.3, 3, 1000], cropZoom: [.2, 5, 1000], cropX: [0, 100, 100], cropY: [0, 100, 100]
  };
  const result = {};
  for (const mode of ['dedicated', 'shared', 'more', 'share']) {
    for (const device of ['desktop', 'mobile']) {
      const candidate = input?.[mode]?.[device];
      if (!candidate || typeof candidate !== 'object') continue;
      const values = {};
      for (const [key, choices] of Object.entries(allowed)) {
        if (choices.has(candidate[key])) values[key] = candidate[key];
      }
      for (const [key, [low, high, scale]] of Object.entries(numbers)) {
        const number = Number(candidate[key]);
        if (candidate[key] === '' || candidate[key] === null || !Number.isFinite(number)) continue;
        values[key] = Math.round(Math.min(high, Math.max(low, number)) * scale) / scale;
      }
      if (/^#[0-9a-f]{6}$/i.test(candidate.cropColor || '')) values.cropColor = candidate.cropColor.toLowerCase();
      if (mode === 'dedicated' && device === 'desktop') {
        if (candidate.layout === 'portrait') values.layout = 'portrait';
        const width = Number(candidate.photoWidth);
        if (Number.isFinite(width) && candidate.photoWidth !== '' && candidate.photoWidth !== null) values.photoWidth = Math.round(Math.min(75, Math.max(25, width)) * 10) / 10;
      }
      if (Object.keys(values).length) {
        result[mode] ||= {};
        result[mode][device] = values;
      }
    }
  }
  return result;
}

function cleanHtml(value) {
  return String(value || '')
    .replace(/<(script|style|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

function enqueue(action) {
  const next = mutation.then(action, action);
  mutation = next.catch(() => {});
  return next;
}

function sendJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  response.end(JSON.stringify(value));
}

function readJson(request, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('That file is too large for the Studio.'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (_) { reject(new Error('The Studio received invalid data.')); }
    });
    request.on('error', reject);
  });
}

function safeSegment(value, fallback) {
  const clean = String(value || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return clean || fallback;
}

// ---- Source files: the code panel and the inspector ----

const sourceRoot = path.join(root, 'src');
const consoleRoot = path.join(sourceRoot, 'bcv2', 'console');
const textExtensions = new Set(['.njk', '.md', '.html', '.json', '.js', '.css', '.xml', '.txt', '.py', '.sh', '.ps1', '.svg']);
const skipDirectories = new Set([path.join(sourceRoot, 'assets', 'images'), path.join(sourceRoot, 'assets', 'bcv2', 'firmware')]);

function sourceFiles() {
  const files = [];
  (function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirectories.has(full)) walk(full);
      } else if (textExtensions.has(path.extname(entry.name).toLowerCase()) && fs.statSync(full).size < 3 * 1024 * 1024) {
        files.push(full);
      }
    }
  }(sourceRoot));
  return files;
}

function relativeSource(file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function isReadOnly(file) {
  return file.startsWith(`${consoleRoot}${path.sep}`);
}

function resolveSource(relative, forWrite = false) {
  const resolved = path.resolve(root, String(relative || ''));
  if (!resolved.startsWith(`${sourceRoot}${path.sep}`)) throw new Error('Studio only opens files inside src/.');
  if (!textExtensions.has(path.extname(resolved).toLowerCase())) throw new Error('Studio only opens text files.');
  if (!fs.existsSync(resolved)) throw new Error(`${relative} does not exist.`);
  if (forWrite && isReadOnly(resolved)) throw new Error('src/bcv2/console/ is copied in from the firmware repository. Change it there.');
  return resolved;
}

// The editor always works with \n; writes put back the file's own line endings and BOM.
function readSource(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const bom = raw.charCodeAt(0) === 0xfeff;
  const body = bom ? raw.slice(1) : raw;
  return {
    bom,
    crlf: body.includes('\r\n'),
    content: body.replace(/\r\n/g, '\n'),
    hash: crypto.createHash('sha256').update(raw).digest('hex')
  };
}

function pageUrlOf(file) {
  if (path.dirname(file) === path.join(sourceRoot, 'posts') && file.endsWith('.njk')) {
    try { return readPosts().posts[path.basename(file, '.njk')]?.url || ''; } catch { return ''; }
  }
  const head = fs.readFileSync(file, 'utf8').slice(0, 3000);
  const front = head.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
  const permalink = front?.[1].match(/^permalink:\s*["']?([^"'\r\n]+?)["']?\s*$/m)?.[1];
  if (permalink) return permalink;
  const name = relativeSource(file).replace(/^src\//, '').replace(/\.(njk|md|html)$/, '');
  return name === 'index' ? '/' : `/${name.replace(/\/index$/, '')}/`;
}

function pageSource(urlPath) {
  return sourceFiles().find((file) => /\.(njk|md|html)$/.test(file) && pageUrlOf(file) === urlPath) || null;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Rendered text collapses whitespace and decodes entities; source text may not.
function textPatterns(value) {
  const clean = String(value).replace(/\s+/g, ' ').trim();
  const pieces = [clean];
  if (clean.length > 70) pieces.push(clean.slice(0, 60), clean.slice(-50));
  if (clean.length > 34) pieces.push(clean.slice(0, 30));
  const patterns = [];
  for (const piece of pieces) {
    const text = piece.trim();
    if (text.length < 3) continue;
    for (const variant of [text, text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')]) {
      patterns.push(variant.split(' ').map(escapeRegExp).join('(?:\\s|&nbsp;)+'));
    }
  }
  return [...new Set(patterns)];
}

function candidatePatterns(candidate) {
  const value = String(candidate.value || '');
  if (!value) return [];
  if (candidate.type === 'text') return textPatterns(value);
  if (candidate.type === 'id') return [`id="${escapeRegExp(value)}"`];
  if (candidate.type === 'class') {
    const first = value.split(/\s+/)[0];
    return [`class="${escapeRegExp(value)}"`, `class="[^"]*?(?<![\\w-])${escapeRegExp(first)}(?![\\w-])`];
  }
  if (candidate.type === 'asset') {
    const clean = value.replace(/[?#].*$/, '').replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/, '');
    const patterns = [escapeRegExp(clean)];
    let name = clean.split('/').filter(Boolean).pop() || '';
    while (name.length >= 8) {
      patterns.push(escapeRegExp(name));
      const dash = name.indexOf('-');
      if (dash < 0) break;
      name = name.slice(dash + 1);
    }
    return [...new Set(patterns)];
  }
  return [];
}

function rankFile(file, pageFile) {
  if (file === pageFile) return 0;
  if (isReadOnly(file)) return 5;
  if (file.includes(`${path.sep}_includes${path.sep}`)) return 1;
  if (file.includes(`${path.sep}_data${path.sep}`)) return 2;
  if (file.endsWith('.css')) return 4;
  return 3;
}

function lineAt(content, index) {
  return content.slice(0, index).split('\n').length;
}

function locate(input) {
  const pageFile = pageSource(String(input.page || ''));
  const files = sourceFiles()
    .map((file) => ({ file, rank: rankFile(file, pageFile), content: readSource(file).content }))
    .sort((a, b) => a.rank - b.rank || a.file.localeCompare(b.file));
  for (const candidate of (Array.isArray(input.candidates) ? input.candidates : []).slice(0, 60)) {
    for (const pattern of candidatePatterns(candidate)) {
      const expression = new RegExp(pattern, 'g');
      const hits = [];
      for (const entry of files) {
        if (candidate.type === 'class' && entry.file.endsWith('.css')) continue;
        for (const match of entry.content.matchAll(expression)) {
          hits.push({ entry, start: match.index, end: match.index + match[0].length });
          if (hits.length > 40) break;
        }
      }
      if (!hits.length) continue;
      const inBest = hits.filter((hit) => hit.entry === hits[0].entry);
      const best = inBest[Math.min(Number(candidate.ordinal) || 0, inBest.length - 1)];
      return {
        path: relativeSource(best.entry.file),
        start: best.start,
        end: best.end,
        line: lineAt(best.entry.content, best.start),
        readOnly: isReadOnly(best.entry.file),
        foundBy: candidate,
        alternatives: hits.filter((hit) => hit !== best).slice(0, 6).map((hit) => ({
          path: relativeSource(hit.entry.file), start: hit.start, end: hit.end, line: lineAt(hit.entry.content, hit.start)
        })),
        styles: styleRules(input.classes, files)
      };
    }
  }
  return { path: null, styles: styleRules(input.classes, files) };
}

function styleRules(classes, files) {
  const rules = [];
  const stylesheets = files.filter((entry) => entry.file.endsWith('.css'));
  for (const name of (Array.isArray(classes) ? classes : []).slice(0, 8)) {
    const expression = new RegExp(`\\.${escapeRegExp(String(name))}(?![\\w-])`);
    for (const entry of stylesheets) {
      const match = expression.exec(entry.content);
      if (!match) continue;
      rules.push({ selector: `.${name}`, path: relativeSource(entry.file), start: match.index, end: match.index + match[0].length, line: lineAt(entry.content, match.index) });
      break;
    }
  }
  return rules;
}

function findInSource(query, page) {
  const needle = String(query || '').toLowerCase();
  if (needle.length < 2) throw new Error('Type at least two characters to search.');
  const pageFile = pageSource(String(page || ''));
  const results = [];
  const files = sourceFiles().sort((a, b) => rankFile(a, pageFile) - rankFile(b, pageFile) || a.localeCompare(b));
  for (const file of files) {
    const { content } = readSource(file);
    const lower = content.toLowerCase();
    for (let index = lower.indexOf(needle); index >= 0 && results.length < 80; index = lower.indexOf(needle, index + needle.length)) {
      const lineStart = content.lastIndexOf('\n', index) + 1;
      const lineEnd = content.indexOf('\n', index);
      results.push({
        path: relativeSource(file),
        start: index,
        end: index + needle.length,
        line: lineAt(content, index),
        text: content.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim().slice(0, 160)
      });
    }
    if (results.length >= 80) break;
  }
  return results;
}

function writeSource(file, content, expectedHash) {
  const current = readSource(file);
  if (expectedHash && expectedHash !== current.hash) throw new Error(`${relativeSource(file)} changed on disk since you opened it. Reopen it, then make your change again.`);
  let text = String(content).replace(/\r\n/g, '\n');
  if (current.crlf) text = text.replace(/\n/g, '\r\n');
  if (current.bom) text = `﻿${text}`;
  const temporary = `${file}.studio-tmp`;
  fs.writeFileSync(temporary, text, 'utf8');
  try { fs.renameSync(temporary, file); } catch (_) {
    // OneDrive sometimes holds the file for a moment.
    fs.writeFileSync(file, text, 'utf8');
    fs.rmSync(temporary, { force: true });
  }
  return readSource(file).hash;
}

let sharpModule = null;
function sharp() {
  sharpModule ||= require(require.resolve('sharp', { paths: [require.resolve('@11ty/eleventy-img', { paths: [root] })] }));
  return sharpModule;
}

// ---- Photos for template pages ----
// Each photo is WebP with no metadata, next to the page's other photos. The upload itself is
// kept in .studio-originals (never published) so its quality can be changed later: Low,
// Medium (the default), High or Lossless. An animated GIF becomes an animated WebP, every
// frame kept.
//
// The level sets the resolution too. The page shows a photo at most 690 px wide (420 px for
// a tall one), so Low makes only that width (700, or 480 tall). The other levels add a file
// about twice as wide (1400, or 960 tall) that sharp screens load: 4K monitors at 200%,
// Macs, phones. A photo narrower than that gets its own width instead, if it's at least a
// quarter wider than the small file.
const originalsRoot = path.join(root, '.studio-originals');
const QUALITY = {
  low: { quality: 55 },
  medium: { quality: 80 },
  high: { quality: 92 },
  lossless: { lossless: true }
};
const photoDirectory = (folder) => path.join(sourceRoot, 'assets', 'images', 'posts', folder);
const photoFiles = (folder, base) => (fs.existsSync(photoDirectory(folder)) ? fs.readdirSync(photoDirectory(folder)) : [])
  .filter((name) => new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d+\\.(webp|gif|webm|mp4)$`).test(name));

function originalOf(folder, base) {
  const directory = path.join(originalsRoot, folder);
  if (!fs.existsSync(directory)) return null;
  const name = fs.readdirSync(directory).find((entry) => entry.startsWith(`${base}.`) && !entry.endsWith('.json'));
  return name ? path.join(directory, name) : null;
}

// /assets/images/posts/<folder>/<base>-<width>.<ext> → { folder, base }
function parsePhotoSrc(src) {
  const match = String(src || '').split('?')[0].match(/^\/assets\/images\/posts\/([a-z0-9_-]+)\/([a-z0-9_-]+)-(\d+)\.(webp|gif|png|jpe?g|webm|mp4)$/i);
  return match ? { folder: match[1], base: match[2] } : null;
}

async function photoSource(file) {
  const buffer = fs.readFileSync(file);
  const metadata = await sharp()(buffer).metadata();
  const frames = metadata.pages || 1;
  if (frames > 1) return { buffer, data: buffer, animated: true, frames, width: metadata.width, height: metadata.pageHeight || metadata.height, format: metadata.format };
  const oriented = await sharp()(buffer).rotate().toBuffer({ resolveWithObject: true });
  return { buffer, data: oriented.data, animated: false, frames: 1, width: oriented.info.width, height: oriented.info.height, format: metadata.format };
}

function photoWidths(source, level) {
  const [small, sharp] = source.height > source.width ? [480, 960] : [700, 1400];
  const widths = [Math.min(small, source.width)];
  if (level !== 'low' && source.width >= small * 1.25) widths.push(Math.min(sharp, source.width));
  return widths;
}

const variantCache = new Map();
async function photoVariant(folder, base, level) {
  const key = `${folder}/${base}:${level}`;
  if (variantCache.has(key)) return variantCache.get(key);
  const original = originalOf(folder, base);
  if (!original || !QUALITY[level]) throw new Error('Studio has no original for this photo.');
  const source = await photoSource(original);
  const widths = photoWidths(source, level);
  const files = [];
  for (const value of widths) {
    const { data, info } = await sharp()(source.data, source.animated ? { animated: true } : {}).resize({ width: value }).webp(QUALITY[level]).toBuffer({ resolveWithObject: true });
    files.push({ name: `${base}-${value}.webp`, width: info.width, height: source.animated ? (info.pageHeight || Math.round(info.height / source.frames)) : info.height, data });
  }
  // Lossless: a GIF can be smaller as itself than as lossless WebP. Stills never are kept
  // as uploaded: that would keep their metadata (camera, location).
  if (level === 'lossless' && source.format === 'gif' && source.width <= widths[widths.length - 1] * 1.3) {
    const largest = files[files.length - 1];
    if (source.buffer.length < largest.data.length) files.splice(0, files.length, { name: `${base}-${source.width}.gif`, width: source.width, height: source.height, data: source.buffer });
  }
  if (variantCache.size > 24) variantCache.delete(variantCache.keys().next().value);
  variantCache.set(key, files);
  return files;
}

// ---- Videos ----
// A video, or an animated GIF added from now on, plays as video: an MP4 (H.264), which every
// browser plays, and a WebP poster from its first frame, shown until it plays. It's many
// times smaller than an animated WebP or GIF (an 8 s loop: 3.2 MB as animated WebP, 174 KB
// as MP4). WebM (VP9) was at most 10% smaller at the same quality, and larger for videos
// exported as MP4, so there's no second copy. FFmpeg makes them; only Studio needs it, not
// the site's build. A video has no srcset, so each level is one width: Low and Medium the
// page's size (700, or 480 tall), High and Best up to twice that for sharp screens. Audio
// and metadata are dropped: it plays muted, like a GIF.
const VIDEO_QUALITY = {
  low: { sharp: false, crf: 30 },
  medium: { sharp: false, crf: 25 },
  high: { sharp: true, crf: 22 },
  lossless: { sharp: true, crf: 17 }
};
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov']);
let ffmpegCheck = null;
const hasFfmpeg = () => (ffmpegCheck ||= command('ffmpeg', ['-version']).then(() => true, () => false));

// A video's width and height as it plays (a phone video's rotation applied).
async function videoSize(file) {
  const output = await command('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json', file]);
  const stream = JSON.parse(output).streams?.[0];
  if (!stream?.width) throw new Error('That file has no video Studio can read.');
  const rotation = Math.abs(Number(stream.side_data_list?.find((data) => 'rotation' in data)?.rotation) || 0);
  return rotation === 90 || rotation === 270 ? { width: stream.height, height: stream.width } : { width: stream.width, height: stream.height };
}

async function videoVariant(folder, base, level) {
  const key = `${folder}/${base}:video:${level}`;
  if (variantCache.has(key)) return variantCache.get(key);
  const original = originalOf(folder, base);
  const settings = VIDEO_QUALITY[level];
  if (!original || !settings) throw new Error('Studio has no original for this video.');
  if (!(await hasFfmpeg())) throw new Error('Videos need FFmpeg. Install it (winget install Gyan.FFmpeg), then restart Studio.');
  const source = await videoSize(original);
  const [small, wide] = source.height > source.width ? [480, 960] : [700, 1400];
  let width = Math.min(settings.sharp && source.width >= small * 1.25 ? wide : small, source.width);
  width -= width % 2;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-video-'));
  try {
    const scale = `scale=${width}:-2:flags=lanczos`;
    const input = ['-v', 'error', '-y', '-i', original, '-an', '-sn', '-map_metadata', '-1'];
    await command('ffmpeg', [...input, '-vf', `${scale},format=yuv420p`, '-c:v', 'libx264', '-crf', String(settings.crf), '-preset', 'slow', '-movflags', '+faststart', path.join(temp, 'video.mp4')]);
    await command('ffmpeg', [...input, '-vf', scale, '-frames:v', '1', path.join(temp, 'poster.png')]);
    const poster = await sharp()(path.join(temp, 'poster.png')).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    const height = poster.info.height;
    const files = [
      { name: `${base}-${width}.mp4`, type: 'video/mp4', width, height, data: fs.readFileSync(path.join(temp, 'video.mp4')) },
      { name: `${base}-${width}.webp`, type: 'image/webp', poster: true, width, height, data: poster.data }
    ];
    if (variantCache.size > 24) variantCache.delete(variantCache.keys().next().value);
    variantCache.set(key, files);
    return files;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

const levelFile = (folder, base) => path.join(originalsRoot, folder, `${base}.json`);
const levelData = (folder, base) => { try { return JSON.parse(fs.readFileSync(levelFile(folder, base), 'utf8')); } catch { return {}; } };
const photoLevel = (folder, base) => levelData(folder, base).level || 'medium';

// 'video' or 'image': set when it was added; an original that is a video file is a video.
function photoKind(folder, base) {
  const kind = levelData(folder, base).kind;
  if (kind) return kind;
  const original = originalOf(folder, base);
  return original && VIDEO_EXTENSIONS.has(path.extname(original).slice(1).toLowerCase()) ? 'video' : 'image';
}

const photoOrVideo = (folder, base, level, kind = photoKind(folder, base)) => (kind === 'video' ? videoVariant(folder, base, level) : photoVariant(folder, base, level));

// Writes a quality's files. Nothing is deleted here: an unsaved page may still use the old
// files. cleanPhotoFiles removes them after a save, once no page refers to them.
async function setPhotoQuality(folder, base, level, kind = photoKind(folder, base)) {
  const files = await photoOrVideo(folder, base, level, kind);
  const directory = photoDirectory(folder);
  fs.mkdirSync(directory, { recursive: true });
  for (const each of files) fs.writeFileSync(path.join(directory, each.name), each.data);
  fs.writeFileSync(levelFile(folder, base), JSON.stringify({ level, kind, files: files.map((each) => each.name) }));
  return files.map((each) => ({ src: `/assets/images/posts/${folder}/${each.name}`, width: each.width, height: each.height, size: each.data.length, type: each.type, poster: each.poster }));
}

// After a save: files of a quality no longer chosen, that no page refers to, are removed.
// Only photos Studio made (with an original kept) are touched.
function cleanPhotoFiles() {
  if (!fs.existsSync(originalsRoot)) return;
  const pages = sourceFiles().filter((each) => !each.startsWith(path.join(sourceRoot, 'assets'))).map((each) => fs.readFileSync(each, 'utf8')).join(' ');
  for (const folder of fs.readdirSync(originalsRoot)) {
    const directory = path.join(originalsRoot, folder);
    if (!fs.statSync(directory).isDirectory()) continue;
    for (const entry of fs.readdirSync(directory).filter((name) => name.endsWith('.json'))) {
      const base = entry.slice(0, -5);
      let current = [];
      try { current = JSON.parse(fs.readFileSync(path.join(directory, entry), 'utf8')).files || []; } catch { continue; }
      for (const name of photoFiles(folder, base)) {
        if (!current.includes(name) && !pages.includes(name)) fs.rmSync(path.join(photoDirectory(folder), name), { force: true });
      }
    }
  }
}

async function addPhoto(input) {
  const match = String(input.data || '').match(/^data:(?:image|video)\/(png|jpeg|webp|gif|avif|tiff|mp4|webm|quicktime);base64,(.+)$/s);
  if (!match) throw new Error('Choose a photo (PNG, JPEG, WebP, GIF, AVIF or TIFF) or a video (MP4, WebM or MOV). Convert HEIC photos to JPEG first.');
  const extension = { jpeg: 'jpg', quicktime: 'mov' }[match[1]] || match[1];
  const data = Buffer.from(match[2], 'base64');
  // Videos, and animated GIFs when FFmpeg is here, become video; everything else a photo.
  let kind = VIDEO_EXTENSIONS.has(extension) ? 'video' : 'image';
  if (extension === 'gif' && ((await sharp()(data).metadata()).pages || 1) > 1 && await hasFfmpeg()) kind = 'video';
  if (kind === 'video' && !(await hasFfmpeg())) throw new Error('Videos need FFmpeg. Install it (winget install Gyan.FFmpeg), then restart Studio.');
  const forPath = relativeSource(resolveSource(input.forPath));
  const folder = forPath.startsWith('src/bcv2/') ? 'bcv2' : safeSegment(path.parse(forPath).name, 'page');
  const name = safeSegment(path.parse(String(input.name || 'photo')).name, 'photo');
  let base = `${folder}-${name}`;
  for (let counter = 2; photoFiles(folder, base).length || originalOf(folder, base); counter += 1) base = `${folder}-${name}-${counter}`;
  fs.mkdirSync(path.join(originalsRoot, folder), { recursive: true });
  const original = path.join(originalsRoot, folder, `${base}.${extension}`);
  fs.writeFileSync(original, data);
  try {
    return await setPhotoQuality(folder, base, 'medium', kind);
  } catch (error) {
    // Nothing is left behind from an upload that didn't work.
    fs.rmSync(original, { force: true });
    fs.rmSync(levelFile(folder, base), { force: true });
    throw error;
  }
}

async function status() {
  const [branch, changes] = await Promise.all([
    command(git, ['branch', '--show-current']),
    command(git, ['status', '--short'])
  ]);
  return { branch, dirty: Boolean(changes), changes: changes ? changes.split(/\r?\n/).length : 0 };
}

// What's saved here but not live, and whether the live site (origin/main) is newer.
async function changes(fetchFirst) {
  let fetchError = '';
  if (fetchFirst) {
    try { await command(git, ['fetch', '--quiet', 'origin', 'main']); } catch (error) { fetchError = `Couldn't reach GitHub, so this compares against the last copy fetched. ${error.message}`; }
  }
  const count = async (range) => Number(await command(git, ['rev-list', '--count', range]).catch(() => '0')) || 0;
  const [branch, porcelain, ahead, behind, last] = await Promise.all([
    command(git, ['branch', '--show-current']),
    command(git, ['status', '--porcelain', '--untracked-files=all']),
    count('origin/main..HEAD'),
    count('HEAD..origin/main'),
    command(git, ['log', '-1', '--format=%h%x09%cI%x09%s'])
  ]);
  const files = porcelain.split(/\r?\n/).filter(Boolean).map((line) => {
    const [, state, file] = line.match(/^\s*(\S+)\s+(.+)$/) || [null, '?', line];
    return { state, path: file.replace(/^"|"$/g, '') };
  });
  const [hash, date, subject] = last.split('\t');
  return { branch, ahead, behind, files, fetchError, lastCommit: { hash, date, subject } };
}

// Studio publishes, syncs and undoes only src/: the site's sources. Anything else in the
// folder (tools, notes, photos dropped in by hand) is never committed or thrown away here.
const studioPrefix = 'Studio: ';

async function bringInLive(state) {
  if (state.branch !== 'main') throw new Error(`This folder is on the branch ${state.branch}, not main. Ask Claude to sort it out.`);
  if (!state.behind) return 0;
  try {
    await command(git, ['merge', '--ff-only', 'origin/main']);
  } catch (error) {
    throw new Error(`The live site has newer changes that clash with what's saved here, so nothing was changed. Sync puts your saved edits back, or ask Claude.\n\n${error.message}`);
  }
  return state.behind;
}

async function publish() {
  const state = await changes(true);
  if (state.fetchError) throw new Error(state.fetchError);
  requireMain(state);
  await bringInLive(state);
  await build();
  await command(git, ['add', '-A', '--', 'src']);
  const staged = (await command(git, ['diff', '--cached', '--name-only', '--', 'src'])).split(/\r?\n/).filter(Boolean);
  if (!staged.length && !state.ahead) throw new Error('Nothing saved in src/ to publish.');
  let published = '';
  if (staged.length) {
    const names = staged.map((file) => file.replace(/^src\//, ''));
    published = `${studioPrefix}${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
    await command(git, ['commit', '-m', published, '--', 'src']);
  }
  await command(git, ['push', 'origin', 'HEAD:main']);
  return { published: published || 'earlier commits', ...(await changes(false)) };
}

// Publish, Undo last publish and Sync work on main only: on another branch they would push
// that branch to the live site or throw away its work.
function requireMain(state) {
  if (state.branch !== 'main') throw new Error(`This folder is on the branch ${state.branch}, not main, so Studio doesn't publish, undo or sync here. Nothing was changed.`);
}

async function undoPublish() {
  const state = await changes(true);
  if (state.fetchError) throw new Error(state.fetchError);
  requireMain(state);
  if (state.ahead || state.behind) throw new Error('This folder and the live site differ, so Studio won\'t undo anything. Sync first, or ask Claude.');
  if (!state.lastCommit.subject.startsWith(studioPrefix)) throw new Error('The latest change on the live site wasn\'t published from Studio, so Studio won\'t undo it. Ask Claude.');
  if (state.files.some((file) => file.path.startsWith('src/'))) throw new Error('Publish or Sync your saved edits first, then undo.');
  await command(git, ['revert', '--no-edit', 'HEAD']);
  await command(git, ['push', 'origin', 'HEAD:main']);
  await buildPreview();
  return { undone: state.lastCommit.subject, ...(await changes(false)) };
}

async function syncWithLive(discard, input = {}) {
  const state = await changes(true);
  if (state.fetchError) throw new Error(state.fetchError);
  requireMain(state);
  if (state.ahead) throw new Error(`${state.ahead} commit${state.ahead === 1 ? '' : 's'} here ${state.ahead === 1 ? 'isn\'t' : 'aren\'t'} on the live site yet. Publish first, or ask Claude.`);
  let backup = null;
  if (discard) {
    backup = await keepBackup('Sync', unsavedChanges(input));
    await command(git, ['checkout', 'HEAD', '--', 'src']);
    await command(git, ['clean', '-fd', '--', 'src']);
  }
  const pulled = await bringInLive(state);
  await buildPreview();
  return { pulled, backup, ...(await changes(false)) };
}

async function api(request, response, url) {
  if (request.method !== 'GET' && request.headers['x-studio-token'] !== token) {
    // Each start of Studio has a new token, so a Studio page from before a restart lands here too.
    sendJson(response, 403, { ok: false, error: request.headers['x-studio-token'] ? 'Studio restarted since this page loaded. Reload the page; unsaved writing comes back as a draft.' : 'This request did not come from the local Studio.' });
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/site') {
    const model = loadSiteModel();
    sendJson(response, 200, { ok: true, ...model, status: await status(), liveUrl: 'https://anasmalas.com/', note: previewNote });
    return;
  }

  // A post's cover, tile, link preview and details (the Cover panel), into posts.json.
  if (request.method === 'POST' && url.pathname === '/api/post/meta') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => savePostMeta(input))) });
    return;
  }

  // The order of the tiles on the Articles or Projects page.
  if (request.method === 'POST' && url.pathname === '/api/post/order') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => savePostOrder(input))) });
    return;
  }

  // A new article or project: a draft page, first on its list.
  if (request.method === 'POST' && url.pathname === '/api/post/link') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => newLinkItem(input))) });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/home') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => saveHome(input))) });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/post/delete') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => deletePost(input))) });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/post/new') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => newPost(input))) });
    return;
  }

  // Backups kept before Sync or Revert throws anything away, and restoring one.
  if (request.method === 'GET' && url.pathname === '/api/backups') {
    sendJson(response, 200, { ok: true, backups: await listBackups() });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/backup') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, backup: await enqueue(() => backupUnsaved(input)) });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/backups/restore') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => restoreBackup(input.ref))) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/changes') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await changes(input.fetch !== false)) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/sync') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => syncWithLive(input.discard === true, input))) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/publish') {
    sendJson(response, 200, { ok: true, ...(await enqueue(publish)), liveUrl: 'https://anasmalas.com/' });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/undo-publish') {
    sendJson(response, 200, { ok: true, ...(await enqueue(undoPublish)) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/source/read') {
    const input = await readJson(request);
    const file = resolveSource(input.path);
    const source = readSource(file);
    sendJson(response, 200, { ok: true, path: relativeSource(file), content: source.content, hash: source.hash, readOnly: isReadOnly(file) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/source/locate') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...locate(input) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/source/find') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, results: findInSource(input.query, input.page) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/source/write') {
    const input = await readJson(request);
    const result = await enqueue(async () => {
      const file = resolveSource(input.path, true);
      const hash = writeSource(file, input.content, input.hash);
      let buildError = '';
      try { await buildPreview(); } catch (error) { buildError = error.message; }
      if (!buildError) { try { cleanPhotoFiles(); } catch (_) {} }
      return { hash, buildError, status: await status() };
    });
    sendJson(response, 200, { ok: true, ...(await result) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/source/photo') {
    // Videos are larger than photos: up to about 110 MB (as base64 in JSON).
    const input = await readJson(request, 150 * 1024 * 1024);
    sendJson(response, 200, { ok: true, images: await addPhoto(input) });
    return;
  }

  // A photo's quality options and the size of each (the largest file, which desktops load).
  if (request.method === 'POST' && url.pathname === '/api/photo/variants') {
    const input = await readJson(request);
    const photo = parsePhotoSrc(input.src);
    if (!photo || !originalOf(photo.folder, photo.base)) { sendJson(response, 200, { ok: true, original: false }); return; }
    // Per level: the size and width of what a sharp screen loads (a photo's largest file; a
    // video's MP4) and its type.
    const kind = photoKind(photo.folder, photo.base);
    const sizes = {};
    const widths = {};
    const kinds = {};
    for (const level of Object.keys(QUALITY)) {
      const files = await photoOrVideo(photo.folder, photo.base, level, kind);
      const main = kind === 'video' ? files[0] : files[files.length - 1];
      sizes[level] = main.data.length;
      widths[level] = main.width;
      kinds[level] = path.extname(files[0].name).slice(1);
    }
    sendJson(response, 200, { ok: true, original: true, video: kind === 'video', level: photoLevel(photo.folder, photo.base), sizes, widths, kinds });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/photo/quality') {
    const input = await readJson(request);
    const photo = parsePhotoSrc(input.src);
    if (!photo || !QUALITY[input.level]) throw new Error('That photo or quality is not one Studio knows.');
    const images = await enqueue(() => setPhotoQuality(photo.folder, photo.base, input.level));
    sendJson(response, 200, { ok: true, images, level: input.level });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/wysiwyg/data-match') {
    const input = await readJson(request);
    const texts = (Array.isArray(input.texts) ? input.texts : []).slice(0, 800).map(String);
    // Each data file is read once for the whole list.
    const files = dataFiles().map((file) => ({ file, raw: fs.readFileSync(file, 'utf8') }));
    sendJson(response, 200, { ok: true, matches: texts.filter((text) => findDataString(text, files).length === 1) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/wysiwyg/save') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => saveOnPage(input))) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/wysiwyg/op') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => blockOperation(input))) });
    return;
  }

  sendJson(response, 404, { ok: false, error: 'Unknown Studio action.' });
}

// ---- On-page editing: write edited regions and data text back into the source ----

function checkUnchanged(file) {
  const relative = relativeSource(file);
  if (previewHashes.get(relative) !== readSource(file).hash) {
    throw new Error(`${relative} changed since the previews were built. Click Revert, then make the change again.`);
  }
}

function regionTarget(id) {
  const match = String(id || '').match(/^(src\/[^:]+):(\d+):(\d+)$/);
  if (!match) throw new Error('Studio sent an unknown part of the page.');
  const file = resolveSource(match[1], true);
  return { file, start: Number(match[2]), end: Number(match[3]) };
}

function checkMarkup(html) {
  const tokens = tokenize(String(html));
  const broken = (element) => element.malformed || element.children.some(broken);
  if (!tokens || broken(buildTree(tokens))) throw new Error('An edited part of the page has unfinished markup, so nothing was saved.');
}

function dataFiles() {
  return sourceFiles().filter((file) => file.includes(`${path.sep}_data${path.sep}`) && file.endsWith('.json'));
}

// Text that comes from a data file is matched as a whole JSON string, and only edited
// when it appears exactly once across the data files.
function findDataString(text, files = null) {
  const needle = JSON.stringify(String(text));
  const hits = [];
  for (const { file, raw } of files || dataFiles().map((each) => ({ file: each, raw: fs.readFileSync(each, 'utf8') }))) {
    for (let index = raw.indexOf(needle); index >= 0; index = raw.indexOf(needle, index + needle.length)) hits.push({ file, index, needle });
  }
  return hits;
}

// Applies edits to files as one change: if the site then fails to build, every file goes back.
async function writeAndBuild(changes) {
  const originals = new Map();
  for (const [file, text] of changes) {
    originals.set(file, fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, text, 'utf8');
  }
  // Git's view of the files, asked while the previews build.
  const gitStatus = status();
  try {
    await buildPreview();
  } catch (error) {
    gitStatus.catch(() => {});
    for (const [file, text] of originals) fs.writeFileSync(file, text, 'utf8');
    await buildPreview().catch(() => {});
    throw new Error(`Nothing was saved: with this change ${error.message.charAt(0).toLowerCase()}${error.message.slice(1)}`);
  }
  try { cleanPhotoFiles(); } catch (_) {}
  return { status: await gitStatus, note: previewNote };
}

const withLineEndings = (raw, text) => (raw.includes('\r\n') ? String(text).replace(/\r?\n/g, '\r\n') : String(text).replace(/\r\n/g, '\n'));

// The files an on-page save would write: each edited region put back in its file, and each
// edited data text in its JSON file. `strict` (a save) refuses parts that changed since the
// previews were built; a backup of unsaved edits takes what still applies.
function onPageChanges(input, strict = true) {
  const byFile = new Map();
  for (const region of Array.isArray(input.regions) ? input.regions : []) {
    let target;
    try {
      target = regionTarget(region.id);
      checkMarkup(region.html);
    } catch (error) { if (strict) throw error; continue; }
    if (!byFile.has(target.file)) byFile.set(target.file, []);
    byFile.get(target.file).push({ start: target.start, end: target.end, text: region.html });
  }
  const changes = new Map();
  for (const [file, edits] of byFile) {
    if (strict) checkUnchanged(file);
    else if (previewHashes.get(relativeSource(file)) !== readSource(file).hash) continue;
    const raw = fs.readFileSync(file, 'utf8');
    edits.sort((a, b) => b.start - a.start);
    edits.forEach((edit, index) => {
      if (edit.end > raw.length || edit.start > edit.end) throw new Error('Studio sent a part of the page that no longer matches the file.');
      if (index && edit.end > edits[index - 1].start) throw new Error('Two edited parts of the page overlap.');
    });
    let text = raw;
    for (const edit of edits) text = text.slice(0, edit.start) + withLineEndings(raw, edit.text) + text.slice(edit.end);
    changes.set(file, text);
  }
  // Data text that changed elsewhere after the page loaded (the Cover panel, another Studio
  // tab, an older draft) can't be placed. Already in place: nothing to do. Otherwise a save
  // that allows it (`partial`) saves the rest and lists it in `changes.skipped`.
  const skipped = [];
  for (const edit of Array.isArray(input.data) ? input.data : []) {
    const hits = findDataString(edit.old);
    if (hits.length !== 1) {
      if (!hits.length && findDataString(edit.new).length) continue;
      if (strict && !input.partial) throw new Error(`"${String(edit.old).slice(0, 60)}" changed somewhere else after this page loaded, so Studio can't tell where your text goes. Nothing was saved.`);
      skipped.push({ old: String(edit.old), new: String(edit.new) });
      continue;
    }
    const { file, needle } = hits[0];
    if (strict) checkUnchanged(file);
    const raw = changes.get(file) || fs.readFileSync(file, 'utf8');
    const index = raw.indexOf(needle);
    changes.set(file, raw.slice(0, index) + JSON.stringify(String(edit.new)) + raw.slice(index + needle.length));
  }
  changes.skipped = skipped;
  return changes;
}

async function saveOnPage(input) {
  const changes = onPageChanges(input);
  const skipped = changes.skipped;
  if (!changes.size) return { status: await status(), note: previewNote, skipped };
  return { ...(await writeAndBuild(changes)), skipped };
}

// Whole-element operations for a region that is a single element, such as one paragraph:
// remove it, duplicate it, or add an element after it.
async function blockOperation(input) {
  const match = String(input.outer || '').match(/^(src\/[^:]+):(\d+):(\d+)$/);
  if (!match) throw new Error('Studio sent an unknown part of the page.');
  const file = resolveSource(match[1], true);
  const start = Number(match[2]);
  const end = Number(match[3]);
  checkUnchanged(file);
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lineStart = raw.lastIndexOf('\n', start - 1) + 1;
  const lineEndIndex = raw.indexOf('\n', end);
  const lineEnd = lineEndIndex < 0 ? raw.length : lineEndIndex + 1;
  const indent = raw.slice(lineStart, start).match(/^[ \t]*/)[0];
  const alone = !raw.slice(lineStart, start).trim() && !raw.slice(end, lineEnd).trim();
  let text;
  if (input.type === 'remove') {
    text = alone ? raw.slice(0, lineStart) + raw.slice(lineEnd) : raw.slice(0, start) + raw.slice(end);
  } else if (input.type === 'duplicate') {
    text = raw.slice(0, end) + eol + indent + raw.slice(start, end) + raw.slice(end);
  } else if (input.type === 'insertAfter') {
    checkMarkup(input.html);
    const html = String(input.html).replace(/\r?\n/g, eol + indent);
    text = raw.slice(0, end) + eol + indent + html + raw.slice(end);
  } else {
    throw new Error('Unknown block action.');
  }
  return writeAndBuild(new Map([[file, text]]));
}

// ---- Articles and projects: Cover panel, tile order, new posts ----

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const assetPath = (value) => {
  const text = String(value || '').trim();
  if (!text) return '';
  if (!/^\/assets\/[^\s"'<>]+$/.test(text)) throw new Error(`${text} isn't a file under /assets/.`);
  if (!fs.existsSync(path.join(sourceRoot, decodeURIComponent(text.split('?')[0])))) throw new Error(`${text} doesn't exist.`);
  return text;
};
const plainText = (value, limit = 600) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit);

async function imageSize(src) {
  try {
    const metadata = await sharp()(path.join(sourceRoot, src)).metadata();
    return { width: metadata.width, height: metadata.pageHeight || metadata.height };
  } catch { return {}; }
}

// The link preview with its crop (posts.json `variants.share.desktop`): a 1200 × 630 JPEG of
// the preview's photo (its own, else the key photo, else the tile's) at its zoom and place, with
// white or the matched color beyond it, saved next to the page's photos as
// <folder>-link-preview.jpg and listed as `share.preview`. Without a crop there's no file and
// LinkedIn, X and chat apps cut the photo from its middle themselves.
const PREVIEW = { width: 1200, height: 630 };
async function renderLinkPreview(id, entry) {
  const source = entry.share?.image || entry.image || entry.tile?.image || '';
  const crop = entry.variants?.share?.desktop;
  const folder = safeSegment(id, 'page');
  const preview = `/assets/images/posts/${folder}/${folder}-link-preview.jpg`;
  const file = path.join(sourceRoot, preview);
  if (!source || !crop) {
    if (entry.share?.preview) {
      fs.rmSync(path.join(sourceRoot, entry.share.preview), { force: true });
      delete entry.share.preview;
      if (!Object.keys(entry.share).length) delete entry.share;
    }
    return;
  }
  const input = path.join(sourceRoot, source);
  const metadata = await sharp()(input).metadata();
  const turned = (metadata.orientation || 1) >= 5;
  const natural = turned ? metadata.height / metadata.width : metadata.width / (metadata.pageHeight || metadata.height);
  const frame = PREVIEW.width / PREVIEW.height;
  const fill = Math.max(natural / frame, frame / natural);
  const zoom = Number.isFinite(Number(crop.cropZoom)) ? Number(crop.cropZoom) : fill;
  const width = Math.max(1, Math.round(zoom * Math.min(1, natural / frame) * PREVIEW.width));
  const height = Math.max(1, Math.round(zoom * Math.min(1, frame / natural) * PREVIEW.height));
  const left = Math.round((PREVIEW.width - width) * (crop.cropX ?? 50) / 100);
  const top = Math.round((PREVIEW.height - height) * (crop.cropY ?? 50) / 100);
  // The part of the sized photo inside the 1200 × 630 frame.
  const cut = { left: Math.max(0, -left), top: Math.max(0, -top) };
  cut.width = Math.min(width - cut.left, PREVIEW.width - Math.max(0, left));
  cut.height = Math.min(height - cut.top, PREVIEW.height - Math.max(0, top));
  const background = crop.cropFill === 'match' && /^#[0-9a-f]{6}$/i.test(crop.cropColor || '') ? crop.cropColor : '#ffffff';
  const layers = [];
  if (cut.width > 0 && cut.height > 0) {
    const photo = await sharp()(input).rotate().resize(width, height, { fit: 'fill' }).extract(cut).toBuffer();
    layers.push({ input: photo, left: Math.max(0, left), top: Math.max(0, top) });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await sharp()({ create: { ...PREVIEW, channels: 3, background } }).composite(layers).jpeg({ quality: 86, mozjpeg: true }).toFile(file);
  entry.share = { ...(entry.share || {}), preview };
}

// Writes posts.json and rebuilds; if the site then doesn't build, posts.json goes back.
async function writePosts(data) {
  return writeAndBuild(new Map([[postsFile, postsText(data)]]));
}

async function savePostMeta(input) {
  const data = readPosts();
  const entry = data.posts?.[input.id];
  if (!entry) throw new Error('That post is not part of this site.');
  const meta = input.meta || {};
  if ('date' in meta) {
    if (meta.date && !DATE.test(meta.date)) throw new Error('Give the date as YYYY-MM-DD.');
    entry.date = meta.date || '';
  }
  if ('summary' in meta) entry.summary = plainText(meta.summary);
  // The label on its tile: Project or Open source, or (empty) from whether it has a repository.
  if ('kind' in meta) {
    if (['Project', 'Open source'].includes(meta.kind)) entry.kind = meta.kind; else delete entry.kind;
  }
  // A subtile item's title and link are set in the Cover panel (it has no page to write on).
  if ('title' in meta && entry.page === 'link') {
    const title = plainText(meta.title, 200);
    if (!title) throw new Error('Give it a title.');
    entry.title = title;
  }
  if ('link' in meta && entry.page === 'link') {
    const link = String(meta.link || '').trim();
    if (!/^https:\/\/[^\s"'<>]+$/.test(link)) throw new Error('The link has to start with https://.');
    entry.url = link;
  }
  if ('repo' in meta) {
    const repo = String(meta.repo || '').trim();
    if (repo && !/^https:\/\/[^\s"'<>]+$/.test(repo)) throw new Error('The repository link has to start with https://.');
    if (repo) entry.repo = repo; else delete entry.repo;
  }
  // The GitHub button's text; View on GitHub isn't stored.
  if ('repoText' in meta) {
    const text = plainText(meta.repoText, 60);
    if (text && text !== 'View on GitHub') entry.repoText = text; else delete entry.repoText;
  }
  if ('image' in meta) entry.image = assetPath(meta.image);
  if ('alt' in meta) entry.alt = plainText(meta.alt, 300);
  if ('variants' in meta) entry.variants = cleanVariants(meta.variants);
  if ('tile' in meta) {
    const tile = { ...(entry.tile || {}) };
    tile.separate = Boolean(meta.tile?.separate);
    const image = assetPath(meta.tile?.image);
    if (image) { tile.image = image; tile.alt = plainText(meta.tile?.alt, 300); } else { delete tile.image; delete tile.alt; }
    // The photo's share of a wide tile, in %; 50 is the default and isn't stored.
    const photoWidth = Math.round(Number(meta.tile?.photoWidth) * 10) / 10;
    if (Number.isFinite(photoWidth) && photoWidth !== 50 && 'photoWidth' in (meta.tile || {})) tile.photoWidth = Math.min(75, Math.max(25, photoWidth));
    else if ('photoWidth' in (meta.tile || {})) delete tile.photoWidth;
    if (!tile.separate) delete tile.separate;
    if (Object.keys(tile).length) entry.tile = tile; else delete entry.tile;
  }
  if ('share' in meta) {
    const image = assetPath(meta.share?.image);
    if (image) {
      const size = await imageSize(image);
      entry.share = { image, alt: plainText(meta.share?.alt, 300), ...(size.width ? { width: size.width, height: size.height } : {}) };
    } else delete entry.share;
  }
  if ('draft' in meta) {
    if (meta.draft) entry.draft = true; else delete entry.draft;
  }
  // Subtiles under its tile on the Projects page: pages of this site, or https links with an
  // optional title (subtilesOf in .eleventy.js).
  if ('subtiles' in meta) {
    const subtiles = (Array.isArray(meta.subtiles) ? meta.subtiles : []).slice(0, 12).map((item) => {
      const text = plainText(item?.text || '', 240);
      if (item?.post) return data.posts[item.post] ? { post: String(item.post), ...(text ? { text } : {}) } : null;
      const url = String(item?.url || '').trim();
      if (!/^https:\/\/[^\s"'<>]+$/.test(url)) return null;
      const title = plainText(item.title || '', 120);
      const photo = item.photo ? assetPath(item.photo) : '';
      return { url, ...(title ? { title } : {}), ...(photo ? { photo } : {}), ...(text ? { text } : {}) };
    }).filter(Boolean);
    if (subtiles.length) entry.subtiles = subtiles; else delete entry.subtiles;
  }
  // Discussion under the page (partials/discussion.njk): its posts on X and LinkedIn, replies
  // picked from X (one link per line), and LinkedIn comments quoted with their authors'
  // permission (blocks split by a blank line: "Name | link to the comment", then the text).
  if ('discussion' in meta) {
    const input = meta.discussion || {};
    const X = /^(www\.|mobile\.)?(x|twitter)\.com$/;
    const LINKEDIN = /^([a-z]+\.)?linkedin\.com$/;
    const link = (value, hosts, what) => {
      const url = String(value || '').trim();
      if (!url) return '';
      let parsed;
      try { parsed = new URL(url); } catch { throw new Error(`"${url.slice(0, 80)}" isn't a link.`); }
      if (parsed.protocol !== 'https:' || !hosts.test(parsed.hostname)) throw new Error(`${url.slice(0, 80)} isn't a link to ${what}.`);
      return url;
    };
    const discussion = {};
    const x = link(input.x, X, 'X');
    const linkedin = link(input.linkedin, LINKEDIN, 'LinkedIn');
    if (x) discussion.x = x;
    if (linkedin) discussion.linkedin = linkedin;
    const replies = [...new Set(String(input.replies || '').split(/\s+/).filter(Boolean).map((url) => {
      const reply = link(url, X, 'X');
      if (!/\/status\/\d+/.test(new URL(reply).pathname)) throw new Error(`${reply.slice(0, 80)} isn't a link to a post on X.`);
      return reply;
    }))].slice(0, 20);
    if (replies.length) discussion.replies = replies;
    const quotes = String(input.quotes || '').split(/\r?\n\s*\r?\n/).map((block) => {
      const [head = '', ...rest] = block.trim().split(/\r?\n/);
      const [name, url] = head.split('|').map((part) => part.trim());
      const text = plainText(rest.join(' '), 1500);
      if (!name && !text) return null;
      if (!name || !text) throw new Error('Each LinkedIn comment needs a first line with the name (then | and a link), then the comment.');
      const href = url ? link(url, LINKEDIN, 'LinkedIn') : '';
      return { name: plainText(name, 80), ...(href ? { url: href } : {}), text };
    }).filter(Boolean).slice(0, 20);
    if (quotes.length) discussion.quotes = quotes;
    if (Object.keys(discussion).length) entry.discussion = discussion; else delete entry.discussion;
  }
  await renderLinkPreview(input.id, entry);
  return writePosts(data);
}

// Deleting an article or project: its page file, its entry and places in posts.json, the
// subtiles that point to it, and its photo folder when no other page uses it. A backup of src/
// comes first (Publish › Backups). `check` only reports what points to it. A page with a layout
// of its own (The Negotiator II) isn't deleted here.
async function deletePost(input) {
  const data = readPosts();
  const entry = data.posts?.[input.id];
  if (!entry) throw new Error('That page is not part of this site.');
  if (entry.page === 'own') throw new Error(`${entry.title} has a page of its own (${entry.url}), so Studio doesn't delete it.`);
  const file = postFile(input.id);
  const others = sourceFiles().filter((each) => each !== file && each !== postsFile && !each.startsWith(path.join(sourceRoot, 'assets')));
  const links = entry.url ? others.filter((each) => fs.readFileSync(each, 'utf8').includes(entry.url)).map(relativeSource) : [];
  const parents = Object.entries(data.posts).filter(([slug, other]) => slug !== input.id && (other.subtiles || []).some((item) => item.post === input.id)).map(([, other]) => other.title);
  if (input.check) return { links, parents };

  const backup = await keepBackup(`Before deleting ${entry.title}`);
  for (const list of LISTS) data.order[list] = (data.order[list] || []).filter((slug) => slug !== input.id);
  delete data.posts[input.id];
  if (data.home) for (const list of LISTS) data.home[list] = (data.home[list] || []).map((slug) => (slug === input.id ? '' : slug));
  for (const other of Object.values(data.posts)) {
    if (!other.subtiles) continue;
    other.subtiles = other.subtiles.filter((item) => item.post !== input.id);
    if (!other.subtiles.length) delete other.subtiles;
  }
  const page = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  fs.rmSync(file, { force: true });
  let result;
  try {
    result = await writePosts(data);
  } catch (error) {
    if (page !== null) fs.writeFileSync(file, page, 'utf8');
    await buildPreview().catch(() => {});
    throw error;
  }
  // Its photos go too, unless another page or entry uses one of them.
  const folder = safeSegment(input.id, 'page');
  const photos = photoDirectory(folder);
  const prefix = `/assets/images/posts/${folder}/`;
  if (fs.existsSync(photos) && !(others.some((each) => fs.readFileSync(each, 'utf8').includes(prefix)) || postsText(data).includes(prefix))) fs.rmSync(photos, { recursive: true, force: true });
  return { ...result, backup };
}

// The home page's slots (posts.json `home`): three per list, each a post on that list or ''
// for the next on the list (homePicks in .eleventy.js).
async function saveHome(input) {
  const data = readPosts();
  const home = {};
  for (const list of LISTS) {
    const slots = [0, 1, 2].map((index) => String((Array.isArray(input[list]) ? input[list] : [])[index] || ''));
    const missing = slots.find((slug) => slug && !(data.order[list] || []).includes(slug) && !(list === 'projects' && data.posts[slug]?.page === 'link'));
    if (missing) throw new Error(`${data.posts[missing]?.title || missing} isn't on the ${list === 'projects' ? 'Projects' : 'Articles'} list.`);
    home[list] = slots;
  }
  if (LISTS.every((list) => home[list].every((slug) => !slug))) delete data.home;
  else data.home = home;
  return writePosts(data);
}

// A subtile item: a tile with no page of its own, under a project on the Projects page, that
// goes to a link (a GitHub repository, say). It lives under `parent`, can be placed under other
// projects too, and can go on the home page. Its photo, title and text are set in its Cover panel.
async function newLinkItem(input) {
  const data = readPosts();
  const parent = data.posts?.[input.parent];
  if (!parent) throw new Error('Choose the project it goes under first.');
  const url = String(input.url || '').trim();
  if (!/^https:\/\/[^\s"'<>]+$/.test(url)) throw new Error('Give a link that starts with https://.');
  const address = new URL(url);
  const github = address.hostname === 'github.com';
  const name = github ? address.pathname.replace(/^\/+|\/+$/g, '') : address.hostname.replace(/^www\./, '');
  const base = safeSegment(name.split('/').pop(), 'link');
  let slug = base;
  for (let counter = 2; data.posts[slug] || fs.existsSync(postFile(slug)); counter += 1) slug = `${base}-${counter}`;
  data.posts[slug] = { title: name, url, page: 'link', parent: String(input.parent), summary: '', image: '', alt: '', variants: {}, ...(github ? { repo: url } : {}) };
  parent.subtiles = [...(parent.subtiles || []), { post: slug }];
  return { ...(await writePosts(data)), id: slug };
}

async function savePostOrder(input) {
  const data = readPosts();
  if (!LISTS.includes(input.list)) throw new Error('Studio sent an unknown list.');
  const current = data.order[input.list] || [];
  const next = Array.isArray(input.order) ? input.order.map(String) : [];
  if (next.length !== current.length || new Set(next).size !== next.length || next.some((slug) => !current.includes(slug))) {
    throw new Error('The tiles changed since the page was loaded. Nothing was moved.');
  }
  data.order[input.list] = next;
  return writePosts(data);
}

// A new post: a draft (not on the live site until Draft is switched off in its Cover panel),
// first on its list, with a page that has one paragraph to start from.
async function newPost(input) {
  const list = LISTS.includes(input.list) ? input.list : 'articles';
  const title = plainText(input.title, 200);
  if (!title) throw new Error('Give the new page a title.');
  const data = readPosts();
  // The address comes from the title: words joined by dashes, cut at a word under 48 letters.
  let base = safeSegment(title.normalize('NFKD').replace(/[̀-ͯ]/g, ''), 'page');
  if (base.length > 48) base = base.slice(0, 48).replace(/-[^-]*$/, '') || base.slice(0, 48);
  let slug = base;
  const section = list === 'projects' ? 'projects' : 'articles';
  const taken = (candidate) => data.posts[candidate] || fs.existsSync(postFile(candidate)) || Object.values(data.posts).some((entry) => entry.url === `/${section}/${candidate}/`);
  for (let counter = 2; taken(slug); counter += 1) slug = `${base}-${counter}`;
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  data.posts[slug] = { title, date, url: `/${section}/${slug}/`, summary: '', image: '', alt: '', variants: {}, draft: true };
  data.order[list] = [slug, ...(data.order[list] || [])];
  const file = postFile(slug);
  const original = fs.readFileSync(postsFile, 'utf8');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '<div class="note-body reading-width">\n  <p>Start writing here.</p>\n</div>\n', 'utf8');
  fs.writeFileSync(postsFile, postsText(data), 'utf8');
  try {
    await buildPreview();
  } catch (error) {
    fs.rmSync(file, { force: true });
    fs.writeFileSync(postsFile, original, 'utf8');
    await buildPreview().catch(() => {});
    throw new Error(`The new page wasn't made: ${error.message}`);
  }
  return { id: slug, status: await status() };
}

// ---- Backups ----
// Before Sync or Revert throws anything away, Studio keeps a backup: a snapshot of src/ as it
// is (files Git doesn't track yet included), with unsaved edits applied for Revert. Each one
// is a commit under refs/studio-backups/ in this folder's Git, never pushed. Git stores a file
// once however many backups have it, so a backup costs only what changed. The newest 20 are
// kept; Git drops the rest from disk in its own time (git gc).
const BACKUP_REFS = 'refs/studio-backups/';
const BACKUP_LIMIT = 20;
// Git can print warnings (line endings) with an object id; the id is the last word that is one.
const objectId = (output) => output.split(/\s+/).filter((word) => /^[0-9a-f]{40,64}$/.test(word)).pop() || '';

// `unsavedOnly`: the backup holds only `extra` (Revert's unsaved edits), compared with the
// files as saved. `replacing` (a backup about to be restored): it holds only the files that
// restore replaces, as they are now. Otherwise it holds src/ as it is, compared with the last
// commit (Sync).
async function keepBackup(label, extra = new Map(), { unsavedOnly = false, replacing = null } = {}) {
  const index = path.join(os.tmpdir(), `studio-backup-${process.pid}-${Date.now()}.index`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const temporary = [];
  try {
    await command(git, ['read-tree', 'HEAD'], { env });
    await command(git, ['add', '-A', '--', 'src'], { env });
    let parent = objectId(await command(git, ['rev-parse', 'HEAD']));
    if (unsavedOnly) {
      const saved = objectId(await command(git, ['write-tree'], { env }));
      parent = objectId(await command(git, ['commit-tree', saved, '-p', parent, '-m', 'Studio backup: the files as saved']));
    }
    if (replacing) {
      // The parent is src/ as it will be after the restore.
      for (const file of replacing.files) {
        if (file.state === 'D') { await command(git, ['update-index', '--force-remove', '--', file.path], { env }); continue; }
        const [mode, , blob] = (await command(git, ['ls-tree', replacing.commit, '--', file.path])).split('\t')[0].trim().split(/\s+/);
        await command(git, ['update-index', '--add', '--cacheinfo', `${mode},${blob},${file.path}`], { env });
      }
      const after = objectId(await command(git, ['write-tree'], { env }));
      parent = objectId(await command(git, ['commit-tree', after, '-p', parent, '-m', 'Studio backup: after the restore']));
      await command(git, ['read-tree', 'HEAD'], { env });
      await command(git, ['add', '-A', '--', 'src'], { env });
    }
    for (const [file, text] of extra) {
      const holder = path.join(os.tmpdir(), `studio-backup-${process.pid}-${temporary.length}-${Date.now()}`);
      fs.writeFileSync(holder, text, 'utf8');
      temporary.push(holder);
      const relative = relativeSource(file);
      const blob = objectId(await command(git, ['hash-object', '-w', `--path=${relative}`, holder]));
      if (!blob) throw new Error(`Git didn't store ${relative} for the backup.`);
      await command(git, ['update-index', '--add', '--cacheinfo', `100644,${blob},${relative}`], { env });
    }
    const tree = objectId(await command(git, ['write-tree'], { env }));
    if (tree === objectId(await command(git, ['rev-parse', `${parent}^{tree}`]))) return null;
    const commit = objectId(await command(git, ['commit-tree', tree, '-p', parent, '-m', `Studio backup: ${label}`]));
    const ref = `${BACKUP_REFS}${new Date().toISOString().replace(/[:.]/g, '-')}`;
    await command(git, ['update-ref', ref, commit]);
    const refs = (await command(git, ['for-each-ref', '--sort=-refname', '--format=%(refname)', BACKUP_REFS])).split(/\r?\n/).filter(Boolean);
    for (const old of refs.slice(BACKUP_LIMIT)) await command(git, ['update-ref', '-d', old]);
    return { ref, label };
  } finally {
    fs.rmSync(index, { force: true });
    temporary.forEach((holder) => fs.rmSync(holder, { force: true }));
  }
}

async function backupFiles(commit) {
  const output = await command(git, ['diff', '--name-status', '--no-renames', `${commit}^`, commit, '--', 'src']);
  return output.split(/\r?\n/).filter(Boolean).map((line) => {
    const [state, file] = line.split('\t');
    return { state, path: file };
  });
}

async function listBackups() {
  const output = await command(git, ['for-each-ref', '--sort=-refname', '--format=%(refname)%09%(objectname)%09%(creatordate:iso-strict)%09%(contents:subject)', BACKUP_REFS]);
  const backups = [];
  for (const line of output.split(/\r?\n/).filter(Boolean)) {
    const [ref, commit, date, subject] = line.split('\t');
    backups.push({ ref, date, label: subject.replace(/^Studio backup: /, ''), files: await backupFiles(commit).catch(() => []) });
  }
  return backups;
}

// Revert: the unsaved edits it's about to throw away, applied to the files, as a backup.
async function backupUnsaved(input) {
  return keepBackup(`Revert · ${plainText(input.page, 120) || 'a page'}`, unsavedChanges(input), { unsavedOnly: true });
}

// Unsaved edits Studio sends before throwing them away: on-page edits, and the code panel's
// file. Edits that no longer fit their file are left out.
function unsavedChanges(input = {}) {
  const changes = onPageChanges(input, false);
  if (input.code?.path) {
    try {
      const file = resolveSource(input.code.path, true);
      changes.set(file, withLineEndings(fs.readFileSync(file, 'utf8'), String(input.code.content ?? '')));
    } catch {}
  }
  return changes;
}

// Puts back the files a backup changed, as they were in it. The state before is a backup too.
async function restoreBackup(ref) {
  if (!String(ref || '').startsWith(BACKUP_REFS)) throw new Error('That isn\'t one of Studio\'s backups.');
  const commit = objectId(await command(git, ['rev-parse', '--verify', `${ref}^{commit}`]).catch(() => { throw new Error('That backup is gone.'); }));
  const files = await backupFiles(commit);
  if (!files.length) throw new Error('That backup has no changes to put back.');
  // The backup's time as on this PC: 2026-12-03 16:51.
  const when = (await command(git, ['log', '-1', '--date=format-local:%Y-%m-%d %H:%M', '--format=%cd', commit])).trim();
  await keepBackup(`Before restoring the backup from ${when}`, new Map(), { replacing: { commit, files } });
  const restore = files.filter((file) => file.state !== 'D').map((file) => file.path);
  // Files only: what's staged for a commit stays as it is.
  if (restore.length) await command(git, ['restore', `--source=${commit}`, '--worktree', '--', ...restore]);
  for (const file of files.filter((each) => each.state === 'D')) fs.rmSync(path.join(root, file.path), { force: true });
  await buildPreview();
  return { restored: files.length, status: await status() };
}

// Files the site copies as they are (addPassthroughCopy in .eleventy.js): the previews serve
// them straight from src, so Studio's builds don't copy them (tools/studio-eleventy.js).
const fromSource = (pathname) => /^\/(assets\/|favicon\.svg$|bcv2\/(console|flash)\/|bcv2\/bcv2\.py$)/.test(pathname);

function staticPath(rootDirectory, pathname) {
  let relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  if (!relative || relative.endsWith('/')) relative += 'index.html';
  const resolved = path.resolve(rootDirectory, relative);
  if (!resolved.startsWith(`${path.resolve(rootDirectory)}${path.sep}`)) return null;
  return resolved;
}

function serveFile(response, file, headers = {}) {
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  response.writeHead(200, {
    'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
    // Studio's own files are checked every time, so an updated Studio is never half old.
    'Cache-Control': file.endsWith('.html') ? 'no-store' : file.startsWith(studioRoot) || file.startsWith(sourceRoot) ? 'no-cache' : 'public, max-age=60',
    ...(file.endsWith('.html') ? headers : {})
  });
  fs.createReadStream(file).pipe(response);
  return true;
}

async function handle(request, response) {
  const url = new URL(request.url, `http://${host}:${port}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await api(request, response, url);
      return;
    }
    if (url.pathname === '/__studio/config.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(`window.__STUDIO__=${JSON.stringify({ token, liveUrl: 'https://anasmalas.com/' })};`);
      return;
    }
    if (url.pathname === '/studio' || url.pathname === '/studio/') {
      response.writeHead(302, { Location: '/__studio/' });
      response.end();
      return;
    }
    if (url.pathname.startsWith('/__studio/')) {
      const pathname = url.pathname.slice('/__studio/'.length);
      if (serveFile(response, staticPath(studioRoot, pathname))) return;
    } else if (fromSource(url.pathname) && serveFile(response, staticPath(sourceRoot, url.pathname))) {
      return;
    } else if (serveFile(response, staticPath(previewRoot, url.pathname), url.searchParams.has('studio-edit')
      // Editing: the page's own scripts stay off, so what's edited is exactly what the template made.
      ? { 'Content-Security-Policy': "script-src 'none'" }
      : {})) {
      return;
    }
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  } catch (error) {
    sendJson(response, 500, { ok: false, error: error.message || 'Studio action failed.' });
  }
}

async function main() {
  process.stdout.write('Building the site…\n');
  await buildPreview();
  const server = http.createServer(handle);
  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error.code === 'EADDRINUSE' ? new Error(`The Studio is already open at http://${host}:${port}/studio/`) : error);
    server.once('error', onError);
    server.listen(port, host, () => {
      server.removeListener('error', onError);
      resolve();
    });
  });
  const studioUrl = `http://${host}:${port}/studio/`;
  process.stdout.write(`\nAnas Malas Studio is ready at ${studioUrl}\n`);
  process.stdout.write('Keep this window open while editing. Press Ctrl+C to stop.\n');
  if (!process.env.STUDIO_NO_OPEN) {
    const opener = process.platform === 'win32'
      ? spawn('cmd.exe', ['/c', 'start', '', studioUrl], { detached: true, stdio: 'ignore', windowsHide: true })
      : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [studioUrl], { detached: true, stdio: 'ignore' });
    opener.unref();
  }
}

main().catch((error) => {
  process.stderr.write(`\nStudio could not start:\n${error.message}\n`);
  process.exitCode = 1;
});
