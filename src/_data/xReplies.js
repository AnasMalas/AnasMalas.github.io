// The X replies picked for each page's Discussion (posts.json `discussion.replies`, set in
// Studio's Cover panel). Each comes from X's oEmbed endpoint, which is free and needs no key,
// and is kept for a day in .cache. The page shows X's own markup for it without X's script, so
// nothing loads from X. A reply that can't be fetched (deleted, private, offline) is left out.
const fs = require("node:fs");
const path = require("node:path");

// X's markup is a blockquote with a paragraph and links; keep it to that.
const clean = (html = "") => String(html)
  .replace(/<script\b[\s\S]*?<\/script>/gi, "")
  .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
  .replace(/javascript\s*:/gi, "")
  .trim();

module.exports = async function () {
  let fetchCached;
  try {
    fetchCached = require(require.resolve("@11ty/eleventy-fetch", { paths: [require.resolve("@11ty/eleventy-img")] }));
  } catch {
    return {};
  }
  let posts = {};
  try { posts = JSON.parse(fs.readFileSync(path.join(__dirname, "posts.json"), "utf8")).posts || {}; } catch {}
  const urls = [...new Set(Object.values(posts).flatMap((entry) => entry.discussion?.replies || []))];
  const replies = {};
  await Promise.all(urls.map(async (url) => {
    const api = `https://publish.x.com/oembed?url=${encodeURIComponent(url)}&omit_script=1&dnt=true&hide_thread=true`;
    try {
      const data = await fetchCached(api, { duration: "1d", type: "json" });
      if (data?.html) replies[url] = { html: clean(data.html), author: data.author_name || "", authorUrl: data.author_url || "" };
    } catch {}
  }));
  return replies;
};
