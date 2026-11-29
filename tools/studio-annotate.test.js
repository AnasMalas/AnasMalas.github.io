const test = require('node:test');
const assert = require('node:assert/strict');
const { annotate } = require('./studio-annotate.js');

const regionsOf = (output) => [...output.matchAll(/data-studio-region="([^"]+)"/g)].map((match) => {
  const [file, start, end] = match[1].split(':');
  return { file, start: Number(start), end: Number(end) };
});

test('marks the outermost plain element as a region, with its inner range', () => {
  const source = '<article class="page">\n  <h1>{{ title }}</h1>\n  <p>Hello <a href="{{ url }}">link</a> world</p>\n</article>\n';
  const output = annotate(source, { file: 'src/page.njk' });
  const regions = regionsOf(output);
  assert.equal(regions.length, 1);
  assert.equal(source.slice(regions[0].start, regions[0].end), source.slice(source.indexOf('>') + 1, source.indexOf('</article>')));
  assert.match(output, /<span class="studio-chip" contenteditable="false" data-studio-expr="%7B%7B%20title%20%7D%7D">\{\{ title \}\}<\/span>/);
  assert.match(output, /<a href="\{\{ url \}\}" data-studio-open="%3Ca%20href%3D%22%7B%7B%20url%20%7D%7D%22%3E">link<\/a>/);
});

test('a video in a figure keeps the page one region', () => {
  const source = '<article class="page">\n  <h2>Title</h2>\n  <figure class="inline-figure"><video autoplay muted loop playsinline poster="/a.webp" width="598" height="472" aria-label="Loop"><source src="/a.mp4" type="video/mp4"></video><figcaption>Caption</figcaption></figure>\n  <p>After</p>\n</article>\n';
  const regions = regionsOf(annotate(source, { file: 'src/page.njk' }));
  assert.equal(regions.length, 1);
  assert.equal(source.slice(regions[0].start, regions[0].end), source.slice(source.indexOf('>') + 1, source.indexOf('</article>')));
});

test('offsets account for front matter', () => {
  const frontMatter = '---\ntitle: x\n---\n';
  const body = '<p>Text</p>\n';
  const output = annotate(body, { file: 'src/a.njk', offset: frontMatter.length });
  const [region] = regionsOf(output);
  assert.equal((frontMatter + body).slice(region.start, region.end), 'Text');
});

test('skips containers with tags, loops and HTML output, but marks their plain children', () => {
  const source = [
    '<div class="wrap">',
    '  {% if show %}<p>Shown</p>{% endif %}',
    '  <ul>{% for item in items %}<li>{{ item }}</li>{% endfor %}</ul>',
    '  <section>{{ body | safe }}</section>',
    '  <h2>Plain</h2>',
    '</div>'
  ].join('\n');
  const output = annotate(source, { file: 'src/b.njk' });
  const inner = regionsOf(output).map((region) => source.slice(region.start, region.end));
  assert.deepEqual(inner, ['Shown', 'Plain']);
});

test('skips malformed elements and forms', () => {
  const source = '<div><p>Open paragraph\n</div><div><form><input name="q"></form></div><footer>Ok</footer>';
  const inner = regionsOf(annotate(source, { file: 'src/c.njk' })).map((region) => source.slice(region.start, region.end));
  assert.deepEqual(inner, ['Ok']);
});

test('steps over quoted ">" and Nunjucks in tags', () => {
  const source = '<p title="a > b" class="{{ cls }}">One {{ key("MODE") }} two</p>';
  const output = annotate(source, { file: 'src/d.njk' });
  const [region] = regionsOf(output);
  assert.equal(source.slice(region.start, region.end), 'One {{ key("MODE") }} two');
  assert.match(output, /data-studio-expr="%7B%7B%20key\(%22MODE%22\)%20%7D%7D"/);
});

test('returns null when nothing is editable', () => {
  assert.equal(annotate('{% for x in xs %}<p>{{ x }}</p>{% endfor %}', { file: 'src/e.njk' }), null);
});
