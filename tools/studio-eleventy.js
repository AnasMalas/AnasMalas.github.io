// Eleventy config for Studio's previews: the site's own config plus region marks for the
// on-page editor (tools/studio-annotate.js). The real build and GitHub never use this.
const fs = require('node:fs');
const path = require('node:path');
const siteConfig = require('../.eleventy.js');
const { annotate } = require('./studio-annotate.js');

// Studio's previews build draft pages too (src/posts/posts.11tydata.js), and show their
// tiles on the Articles and Projects pages, marked as drafts.
process.env.STUDIO_DRAFTS = '1';

module.exports = function (eleventyConfig) {
  // Files the site copies as they are: Studio serves them from src (fromSource in
  // tools/studio-server.js), so its builds skip copying them.
  const addPassthroughCopy = eleventyConfig.addPassthroughCopy;
  eleventyConfig.addPassthroughCopy = () => eleventyConfig;
  let result;
  try { result = siteConfig(eleventyConfig); } finally { eleventyConfig.addPassthroughCopy = addPassthroughCopy; }
  eleventyConfig.addGlobalData('studioDrafts', true);
  eleventyConfig.addPreprocessor('studio-regions', 'njk,html', function (data, content) {
    const file = path.relative(process.cwd(), path.resolve(this.inputPath)).split(path.sep).join('/');
    if (!file.startsWith('src/') || /\.(xml|json|txt)\.njk$/.test(file)) return undefined;
    const raw = fs.readFileSync(file, 'utf8');
    const offset = raw.endsWith(content) ? raw.length - content.length : -1;
    if (offset < 0) return undefined;
    return annotate(content, { file, offset }) || undefined;
  });
  return result;
};
