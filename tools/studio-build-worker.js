// Studio's preview builds, in one long-lived process started by tools/studio-server.js, so
// Eleventy loads once: a build takes about a second instead of six. Before each build, the
// site's files that changed since the last one are dropped from Eleventy's caches, the way its
// watch mode does it, so every build sees the files as they are now. Builds run one at a time.
// This process only builds Studio's previews; the real site (_site) never builds here.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const eleventyDir = fs.realpathSync(path.join(root, 'node_modules', '@11ty', 'eleventy'));
const { Eleventy } = require(eleventyDir);
const NODE_MODULES = `${path.sep}node_modules${path.sep}`;

// What Eleventy reads: everything under src except the copied-only folders, and the configs.
const SKIP = ['src/assets', 'src/bcv2/console', 'src/bcv2/flash'].map((dir) => path.join(root, dir));
function trackedFiles(dir = path.join(root, 'src'), list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!SKIP.includes(full)) trackedFiles(full, list); } else list.push(full);
  }
  return list;
}
const CONFIGS = ['.eleventy.js', 'tools/studio-eleventy.js', 'tools/studio-annotate.js'].map((file) => path.join(root, file));
const relative = (file) => `./${path.relative(root, file).split(path.sep).join('/')}`;

let seen = null;
function changedFiles() {
  const now = new Map();
  for (const file of [...trackedFiles(), ...CONFIGS]) {
    try { const stat = fs.statSync(file); now.set(file, `${stat.mtimeMs}:${stat.size}`); } catch {}
  }
  const changed = seen ? [...now].filter(([file, stamp]) => seen.get(file) !== stamp).map(([file]) => file) : [];
  if (seen) for (const file of seen.keys()) if (!now.has(file)) changed.push(file);
  seen = now;
  return changed;
}

let bus = null;
async function build({ config, output }) {
  bus = bus || (await import(pathToFileURL(path.join(eleventyDir, 'src', 'EventBus.js')).href)).default;
  const changed = changedFiles().map(relative);
  // The site's own modules load fresh each build; the config file is re-imported too, so a
  // changed .eleventy.js reaches it through tools/studio-eleventy.js.
  for (const key of Object.keys(require.cache)) if (key.startsWith(root) && !key.includes(NODE_MODULES)) delete require.cache[key];
  const reimport = [...new Set([...changed, ...(config ? [relative(path.join(root, config))] : [])])];
  if (reimport.length) await bus.emit('eleventy.importCacheReset', reimport);
  for (const file of changed) await bus.emit('eleventy.resourceModified', file, [], {});
  const eleventy = new Eleventy('src', output, { source: 'cli', configPath: config || undefined, quietMode: true });
  await eleventy.write();
}

// Eleventy's errors wrap the cause; send each distinct message, as the command line shows them.
function messageOf(error) {
  const messages = [];
  for (let each = error; each && messages.length < 5; each = each.originalError || each.cause) {
    const text = String(each.message || '').trim();
    if (text && !messages.includes(text)) messages.push(text);
  }
  return messages.join('\n') || 'Unknown error';
}

let queue = Promise.resolve();
process.on('message', (job) => {
  queue = queue.then(() => build(job)).then(
    () => process.send({ id: job.id, ok: true }),
    (error) => process.send({ id: job.id, ok: false, error: messageOf(error) })
  );
});
// Studio closed: so does this.
process.on('disconnect', () => process.exit(0));
