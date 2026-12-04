// Every page in src/posts is an article or project. What its cover, tile and link preview
// show is in src/_data/posts.json under the file's name; the file itself is the page body.
// A draft isn't built on the live site; Studio's previews build it (STUDIO_DRAFTS).
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const entryOf = (data) => data.posts.posts[data.page.fileSlug] || {};
const previewVersion = (src) => {
  try { return crypto.createHash('sha256').update(fs.readFileSync(path.join('src', src))).digest('hex').slice(0, 10); } catch { return '0'; }
};

module.exports = {
  layout: 'layouts/article.njk',
  tags: ['post'],
  postPage: true,
  eleventyComputed: {
    post: (data) => data.page.fileSlug,
    permalink: (data) => {
      const entry = entryOf(data);
      if (!entry.url || (entry.draft && !process.env.STUDIO_DRAFTS)) return false;
      return entry.url;
    },
    title: (data) => `${entryOf(data).title || data.page.fileSlug} — Anas Malas`,
    description: (data) => entryOf(data).summary || entryOf(data).title || '',
    // The link preview: the 1200 x 630 file Studio makes from its crop (with ?v= so LinkedIn and X
    // fetch a changed one), else its own photo, the key photo or the tile's.
    shareImage: (data) => {
      const entry = entryOf(data);
      if (entry.share?.preview) return `${entry.share.preview}?v=${previewVersion(entry.share.preview)}`;
      return entry.share?.image || entry.image || entry.tile?.image || '';
    },
    shareImageAlt: (data) => (entryOf(data).share?.image ? entryOf(data).share.alt : entryOf(data).alt || entryOf(data).tile?.alt) || '',
    shareImageWidth: (data) => (entryOf(data).share?.preview ? 1200 : entryOf(data).share?.width || ''),
    shareImageHeight: (data) => (entryOf(data).share?.preview ? 630 : entryOf(data).share?.height || '')
  }
};
