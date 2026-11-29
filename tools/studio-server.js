const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const studioRoot = path.join(__dirname, 'studio');
// Previews are built into .studio-site with region marks for the on-page editor
// (tools/studio-eleventy.js). The real site still builds into _site. A second Studio, such
// as a test copy on another port, sets STUDIO_PREVIEW_DIR so the two don't share previews.
const previewRoot = path.resolve(root, process.env.STUDIO_PREVIEW_DIR || '.studio-site');
const { tokenize, buildTree } = require('./studio-annotate.js');
const contentFile = path.join(root, 'src', '_data', 'studioContent.json');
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
    await eleventy(['--config=tools/studio-eleventy.js', `--output=${previewRoot}`]);
    previewNote = '';
  } catch (marked) {
    await eleventy([`--output=${previewRoot}`]);
    previewNote = `On-page editing is off for this version: ${marked.message.split('\n').slice(0, 4).join(' ')}`;
  }
}

function clearDataCache() {
  for (const name of ['studioContent.json', 'presentation.js', 'siteContent.js', 'linkedin.js']) {
    const resolved = path.join(root, 'src', '_data', name);
    try { delete require.cache[require.resolve(resolved)]; } catch (_) {}
  }
}

function loadSiteModel() {
  clearDataCache();
  const content = require(path.join(root, 'src', '_data', 'siteContent.js'));
  const presentation = require(path.join(root, 'src', '_data', 'presentation.js'));
  const seen = new Set();
  const posts = [...content.articles, ...content.projects, ...content.openSource]
    .filter((item) => {
      if (seen.has(item.slug)) return false;
      seen.add(item.slug);
      return !item.placeholder;
    })
    .map((item) => ({
      id: item.slug,
      type: 'post',
      group: item.section,
      kind: item.kind,
      title: item.studio?.title || presentation[item.slug]?.displayTitle || item.title || item.paragraphs?.[0]?.split('\n')[0] || item.slug,
      url: item.fullPageUrl,
      sectionUrl: item.sectionUrl,
      presentation: presentation[item.slug] || {}
    }));
  return {
    posts,
    // Pages with a `source` are templates: Studio edits their code, never a saved copy of their HTML.
    pages: [
      { id: 'about', type: 'page', group: 'pages', kind: 'Page', title: 'About', url: '/about/' },
      { id: '7999', type: 'page', group: 'projects', kind: 'Project', title: 'Project 7999', url: '/7999/', source: 'src/7999.njk' },
      { id: 'bcv2', type: 'page', group: 'bcv2', kind: 'BCv2', title: 'The Negotiator II guide', url: '/bcv2/', source: 'src/bcv2/index.njk' },
      { id: 'bcv2-update', type: 'page', group: 'bcv2', kind: 'BCv2', title: 'Update page', url: '/bcv2/update/', source: 'src/bcv2/update.njk' },
      { id: 'bcv2-changelog', type: 'page', group: 'bcv2', kind: 'BCv2', title: 'Changelog', url: '/bcv2/changelog/', source: 'src/bcv2/changelog.njk' }
    ]
  };
}

function readStudioContent() {
  return JSON.parse(fs.readFileSync(contentFile, 'utf8'));
}

function writeStudioContent(content) {
  const temporary = `${contentFile}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(content, null, 2)}\n`, 'utf8');
  fs.renameSync(temporary, contentFile);
}

function cleanVariants(input) {
  const allowed = {
    titlePlacement: new Set(['outside', 'top', 'bottom', 'left', 'right', 'fade']),
    cropAspect: new Set(['wide', 'landscape']),
    cropFill: new Set(['blank', 'match'])
  };
  const result = {};
  for (const mode of ['dedicated', 'shared']) {
    for (const device of ['desktop', 'mobile']) {
      const candidate = input?.[mode]?.[device];
      if (!candidate || typeof candidate !== 'object') continue;
      const values = {};
      for (const [key, choices] of Object.entries(allowed)) {
        if (choices.has(candidate[key])) values[key] = candidate[key];
      }
      for (const key of ['cropX', 'cropY', 'cropZoom']) {
        const number = Number(candidate[key]);
        if (!Number.isFinite(number)) continue;
        values[key] = key === 'cropZoom'
          ? Math.min(3, Math.max(.5, number))
          : Math.min(100, Math.max(-100, number));
      }
      if (/^#[0-9a-f]{6}$/i.test(candidate.cropColor || '')) values.cropColor = candidate.cropColor.toLowerCase();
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

async function undoPublish() {
  const state = await changes(true);
  if (state.fetchError) throw new Error(state.fetchError);
  if (state.ahead || state.behind) throw new Error('This folder and the live site differ, so Studio won\'t undo anything. Sync first, or ask Claude.');
  if (!state.lastCommit.subject.startsWith(studioPrefix)) throw new Error('The latest change on the live site wasn\'t published from Studio, so Studio won\'t undo it. Ask Claude.');
  if (state.files.some((file) => file.path.startsWith('src/'))) throw new Error('Publish or Sync your saved edits first, then undo.');
  await command(git, ['revert', '--no-edit', 'HEAD']);
  await command(git, ['push', 'origin', 'HEAD:main']);
  await buildPreview();
  return { undone: state.lastCommit.subject, ...(await changes(false)) };
}

async function syncWithLive(discard) {
  const state = await changes(true);
  if (state.fetchError) throw new Error(state.fetchError);
  if (state.ahead) throw new Error(`${state.ahead} commit${state.ahead === 1 ? '' : 's'} here ${state.ahead === 1 ? 'isn\'t' : 'aren\'t'} on the live site yet. Publish first, or ask Claude.`);
  if (discard) {
    await command(git, ['checkout', 'HEAD', '--', 'src']);
    await command(git, ['clean', '-fd', '--', 'src']);
  }
  const pulled = await bringInLive(state);
  await buildPreview();
  return { pulled, ...(await changes(false)) };
}

async function api(request, response, url) {
  if (request.method !== 'GET' && request.headers['x-studio-token'] !== token) {
    sendJson(response, 403, { ok: false, error: 'This request did not come from the local Studio.' });
    return;
  }

  if (request.method === 'GET' && url.pathname === '/api/site') {
    const model = loadSiteModel();
    sendJson(response, 200, { ok: true, ...model, status: await status(), liveUrl: 'https://anasmalas.com/', note: previewNote });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/save') {
    const input = await readJson(request);
    const result = await enqueue(async () => {
      const content = readStudioContent();
      if (input.type === 'post') {
        const known = loadSiteModel().posts.some((item) => item.id === input.id);
        if (!known) throw new Error('That post is not part of this site.');
        const previous = content.posts[input.id] || {};
        content.posts[input.id] = {
          ...previous,
          title: String(input.title || '').trim(),
          bodyHtml: cleanHtml(input.bodyHtml),
          presentation: {
            ...(previous.presentation || {}),
            ...Object.fromEntries(Object.entries(input.presentation || {}).filter(([key]) => ['date', 'image', 'alt', 'fit', 'repo', 'relatedUrl', 'relatedLabel', 'titlePlacement'].includes(key))),
            defaultExpanded: Boolean(input.presentation?.defaultExpanded),
            variants: cleanVariants(input.presentation?.variants)
          }
        };
      } else if (input.type === 'page' && input.id !== 'about') {
        // Saving the guide's HTML here would replace its template for good.
        throw new Error('Edit this page through its code: click Edit code.');
      } else if (input.type === 'page') {
        content.pages[input.id] = {
          ...(content.pages[input.id] || {}),
          title: String(input.title || '').trim(),
          bodyHtml: cleanHtml(input.bodyHtml)
        };
      } else {
        throw new Error('The Studio cannot save this page yet.');
      }
      writeStudioContent(content);
      await buildPreview();
      return status();
    });
    sendJson(response, 200, { ok: true, status: await result });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/reorder') {
    const input = await readJson(request);
    const result = await enqueue(async () => {
      const model = loadSiteModel();
      const post = model.posts.find((item) => item.id === input.id);
      if (!post) throw new Error('That post is not part of this site.');
      if (!['up', 'down'].includes(input.direction)) throw new Error('Choose whether to move the post up or down.');
      const ids = model.posts.filter((item) => item.group === post.group).map((item) => item.id);
      const index = ids.indexOf(post.id);
      const target = input.direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= ids.length) return status();
      [ids[index], ids[target]] = [ids[target], ids[index]];
      const content = readStudioContent();
      content.order ||= {};
      content.order[post.group] = ids;
      writeStudioContent(content);
      await buildPreview();
      return status();
    });
    sendJson(response, 200, { ok: true, status: await result });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/upload') {
    const input = await readJson(request);
    const match = String(input.data || '').match(/^data:(image\/(?:png|jpeg|webp|gif|svg\+xml));base64,(.+)$/s);
    if (!match) throw new Error('Choose a PNG, JPEG, WebP, GIF, or SVG image.');
    const extensions = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/svg+xml': '.svg' };
    const slug = safeSegment(input.slug, 'page');
    const original = path.parse(String(input.name || 'image'));
    const filename = `${safeSegment(original.name, 'image')}${extensions[match[1]]}`;
    const directory = path.join(root, 'src', 'assets', 'images', 'posts', slug);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, filename), Buffer.from(match[2], 'base64'));
    sendJson(response, 200, { ok: true, path: `/assets/images/posts/${slug}/${filename}` });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/changes') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await changes(input.fetch !== false)) });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/api/sync') {
    const input = await readJson(request);
    sendJson(response, 200, { ok: true, ...(await enqueue(() => syncWithLive(input.discard === true))) });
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
    sendJson(response, 200, { ok: true, matches: texts.filter((text) => findDataString(text).length === 1) });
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
function findDataString(text) {
  const needle = JSON.stringify(String(text));
  const hits = [];
  for (const file of dataFiles()) {
    const raw = fs.readFileSync(file, 'utf8');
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
  try {
    await buildPreview();
  } catch (error) {
    for (const [file, text] of originals) fs.writeFileSync(file, text, 'utf8');
    await buildPreview().catch(() => {});
    throw new Error(`Nothing was saved: with this change ${error.message.charAt(0).toLowerCase()}${error.message.slice(1)}`);
  }
  try { cleanPhotoFiles(); } catch (_) {}
  return { status: await status(), note: previewNote };
}

const withLineEndings = (raw, text) => (raw.includes('\r\n') ? String(text).replace(/\r?\n/g, '\r\n') : String(text).replace(/\r\n/g, '\n'));

async function saveOnPage(input) {
  const byFile = new Map();
  for (const region of Array.isArray(input.regions) ? input.regions : []) {
    const target = regionTarget(region.id);
    checkMarkup(region.html);
    if (!byFile.has(target.file)) byFile.set(target.file, []);
    byFile.get(target.file).push({ start: target.start, end: target.end, text: region.html });
  }
  const changes = new Map();
  for (const [file, edits] of byFile) {
    checkUnchanged(file);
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
  for (const edit of Array.isArray(input.data) ? input.data : []) {
    const hits = findDataString(edit.old);
    if (hits.length !== 1) throw new Error(`"${String(edit.old).slice(0, 60)}" is no longer in exactly one data file, so it wasn't saved.`);
    const { file, needle } = hits[0];
    checkUnchanged(file);
    const raw = changes.get(file) || fs.readFileSync(file, 'utf8');
    const index = raw.indexOf(needle);
    changes.set(file, raw.slice(0, index) + JSON.stringify(String(edit.new)) + raw.slice(index + needle.length));
  }
  if (!changes.size) return { status: await status(), note: previewNote };
  return writeAndBuild(changes);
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
    } else if (url.pathname.startsWith('/assets/') && serveFile(response, staticPath(sourceRoot, url.pathname))) {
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
