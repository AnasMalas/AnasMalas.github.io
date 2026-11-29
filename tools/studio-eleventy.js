// Eleventy config for Studio's previews: the site's own config plus region marks for the
// on-page editor (tools/studio-annotate.js). The real build and GitHub never use this.
const fs = require('node:fs');
const path = require('node:path');
const siteConfig = require('../.eleventy.js');
const { annotate } = require('./studio-annotate.js');

module.exports = function (eleventyConfig) {
  const result = siteConfig(eleventyConfig);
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
